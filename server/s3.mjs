import {
  S3Client,GetObjectCommand,PutObjectCommand,ListObjectsV2Command,DeleteObjectsCommand,
  GetBucketVersioningCommand,GetBucketAclCommand,GetBucketPolicyCommand,
} from '@aws-sdk/client-s3';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';
import {LIMITS} from './config.mjs';
import {validId} from './index-store.mjs';

export const ROOT='poslanie/pilot/v1/';
const giftPrefix=id=>{
  if(!validId(id)) throw new Error('Invalid storage key');
  return ROOT+id+'/';
};
export const documentKey=id=>giftPrefix(id)+'gift.json';
export const assetKey=(id,asset)=>{
  if(!validId(asset)) throw new Error('Invalid asset key');
  return giftPrefix(id)+'media/'+asset;
};

export function timewebS3(config) {
  const client=new S3Client({
    endpoint:config.endpoint,region:config.region,
    credentials:config.credentials,forcePathStyle:true,
    requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED',
    maxAttempts:2,requestHandler:{connectionTimeout:5000,requestTimeout:30000},
  });
  const Bucket=config.bucket;
  const send=(command,signal)=>client.send(command,{abortSignal:signal??AbortSignal.timeout(30000)});
  const openPrincipal=principal=>principal==='*'||(principal && typeof principal==='object'&&Object.values(principal).flat().includes('*'));
  return {
    async check() {
      const version=await send(new GetBucketVersioningCommand({Bucket}));
      if(version.Status)throw new Error('Pilot requires a bucket without object versioning.');
      const acl=await send(new GetBucketAclCommand({Bucket}));
      if(acl.Grants?.some(grant=>/\/(?:AllUsers|AuthenticatedUsers)$/.test(grant.Grantee?.URI||''))) {
        throw new Error('Pilot requires a private S3 bucket.');
      }
      const result=await send(new GetBucketPolicyCommand({Bucket})).catch(error=>{
        if(error.name==='NoSuchBucketPolicy')return null;
        throw error;
      });
      if(result?.Policy) {
        const statements=[JSON.parse(result.Policy).Statement].flat();
        if(statements.some(rule=>rule?.Effect==='Allow'&&(openPrincipal(rule.Principal)||rule.NotPrincipal))) {
          throw new Error('Pilot requires a private S3 bucket.');
        }
      }
    },
    put:(Key,Body,ContentType)=>send(new PutObjectCommand({Bucket,Key,Body,ContentType,CacheControl:'private, no-store'})),
    async data(Key,limit=LIMITS.audio) {
      const r=await send(new GetObjectCommand({Bucket,Key}));
      if(r.ContentLength>limit) {r.Body.destroy();throw new Error('Stored object exceeds limit');}
      const parts=[];
      let length=0;
      for await (const part of r.Body) {
        length+=part.length;
        if(length>limit) {r.Body.destroy();throw new Error('Stored object exceeds limit');}
        parts.push(part);
      }
      return Buffer.concat(parts,length);
    },
    signed:(Key,seconds)=>getSignedUrl(client,new GetObjectCommand({Bucket,Key}),{expiresIn:seconds}),
    async removeGift(id) {
      const Prefix=giftPrefix(id);
      // Read the first page again after each delete so continuation cursors cannot skip keys.
      for(let page=0; page<5; page++) {
        const result=await send(new ListObjectsV2Command({Bucket,Prefix,MaxKeys:1000}));
        const Objects=(result.Contents||[]).filter(item=>item.Key?.startsWith(Prefix)).map(({Key})=>({Key}));
        if(!Objects.length) return;
        const batch=await send(new DeleteObjectsCommand({Bucket,Delete:{Objects,Quiet:true}}));
        if(batch.Errors?.length) throw new Error('Some S3 objects were not deleted.');
      }
      throw new Error('Storage cleanup exceeded the expected number of pages.');
    },
    destroy:()=>client.destroy(),
  };
}
