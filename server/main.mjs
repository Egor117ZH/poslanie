import {mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
import {configuration} from './config.mjs';
import {openIndex} from './index-store.mjs';
import {timewebS3} from './s3.mjs';
import {createApi} from './api.mjs';

try {
  const config=configuration();
  await mkdir(dirname(config.database),{recursive:true,mode:0o700});
  const index=openIndex(config.database);
  const storage=timewebS3(config);
  // A bucket with retained object versions would break actual deletion.
  await storage.check();
  const api=createApi({config,index,storage});
  api.server.listen(config.port,'127.0.0.1',()=>console.info('POSLANIE pilot storage listening on loopback.'));
  const clean=()=>api.sweep().catch(()=>console.warn('Storage cleanup will retry.'));
  void clean();
  const timer=setInterval(clean,60000);
  const stop=()=>{
    clearInterval(timer);
    api.server.close(()=>{storage.destroy();index.close();});
  };
  process.once('SIGTERM',stop);
  process.once('SIGINT',stop);
} catch(error) {
  const text=error instanceof Error?error.message:'';
  const safe=/^(?:Missing or invalid server environment variable|Invalid HTTPS|Invalid Timeweb S3|Provide two distinct|Set POSLANIE_STORAGE_MODE|Pilot requires a (?:bucket|private S3 bucket))/.test(text);
  console.error(safe?text:'Could not start POSLANIE storage. Check bucket access and server configuration.');
  process.exitCode=1;
}
