import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import selfsigned from 'selfsigned';

export const local = join(process.env.LOCALAPPDATA || join(homedir(),'.local','share'), 'SeaCart0278');
const folder = join(local,'https');
const pem = join(folder,'seacart_local.pem');
const pair = join(folder,'server-v2.json');

export async function prepareTLS() {
  mkdirSync(folder,{recursive:true,mode:0o700});
  if (!existsSync(pair)) {
    const data = await selfsigned.generate([{name:'commonName',value:'SeaCart Local'}], {
      keySize:2048,algorithm:'sha256',
      notBeforeDate:new Date(Date.now()-86400000),
      notAfterDate:new Date(Date.now()+730*86400000),
      extensions:[
        {name:'basicConstraints',cA:false},
        {name:'keyUsage',digitalSignature:true,keyEncipherment:true},
        {name:'extKeyUsage',serverAuth:true},
        {name:'subjectAltName',altNames:[
          {type:7,ip:'10.0.2.2'},{type:7,ip:'127.0.0.1'},{type:2,value:'localhost'}
        ]}
      ]
    });
    try {
      writeFileSync(pair,JSON.stringify({cert:data.cert,key:data.private}),{mode:0o600,flag:'wx'});
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  const {cert,key} = JSON.parse(readFileSync(pair,'utf8'));
  const x509 = new X509Certificate(cert);
  if (!x509.checkPrivateKey(createPrivateKey(key)) || !x509.checkIP('10.0.2.2') ||
      !x509.checkIP('127.0.0.1') || Date.parse(x509.validTo) <= Date.now()) {
    throw Error('Sertifikat lokal tidak valid. Ikuti petunjuk pembaruan HTTPS di README.');
  }
  // Salin sertifikat publik saja. Kunci privat tetap di profil pengguna.
  if (!existsSync(pem) || readFileSync(pem,'utf8') !== cert) writeFileSync(pem,cert);
  return {key,cert,minVersion:'TLSv1.2'};
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await prepareTLS();
