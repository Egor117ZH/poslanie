#!/usr/bin/env bash
set +x
set -Eeuo pipefail
[[ $(id -u) == 0 ]] || { echo 'Запустите через sudo bash.'; exit 1; }
file=/etc/poslanie/storage.env
install -d -m 700 -o root -g root /etc/poslanie
[[ ! -e "$file" && ! -L "$file" ]] || { echo 'Конфигурация уже существует. Скрипт её не перезаписывает.'; exit 1; }
umask 077
read -rsp 'Timeweb S3 Access Key: ' access; printf '\n'
read -rsp 'Timeweb S3 Secret Key: ' secret; printf '\n'
[[ "$access" =~ ^[a-zA-Z0-9._+=/-]+$ && "$secret" =~ ^[a-zA-Z0-9._+=/-]+$ ]] ||
  { echo 'Проверьте форматы ключей в панели Timeweb Cloud.'; exit 1; }
pilot=$(openssl rand -hex 32)
media=$(openssl rand -hex 32)
stage=$(mktemp /etc/poslanie/.storage.XXXXXX)
trap 'rm -f -- "$stage"' EXIT
{
  printf 'POSLANIE_STORAGE_MODE=pilot\nPOSLANIE_ORIGIN=https://poslanie.store\n'
  printf 'POSLANIE_S3_ENDPOINT=https://s3.twcstorage.ru\nPOSLANIE_S3_BUCKET=poslanie-gifts\n'
  printf 'AWS_ACCESS_KEY_ID="%s"\nAWS_SECRET_ACCESS_KEY="%s"\n' "$access" "$secret"
  printf 'POSLANIE_PILOT_TOKEN=%s\nPOSLANIE_MEDIA_SECRET=%s\n' "$pilot" "$media"
} > "$stage"
chmod 600 "$stage"
ln -T -- "$stage" "$file"
unset access secret pilot media
echo 'Серверная конфигурация записана в /etc/poslanie/storage.env с правами 0600.'
