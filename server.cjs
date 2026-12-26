const http=require('http'),fs=require('fs'),path=require('path'),{execFile}=require('child_process');
const root=__dirname;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.glb':'model/gltf-binary','.png':'image/png','.md':'text/plain; charset=utf-8','.json':'application/json'};
const server=http.createServer((req,res)=>{try{const relative=decodeURIComponent(new URL(req.url,'http://localhost').pathname);const file=path.resolve(root,'.'+(relative==='/'?'/index.html':relative));if(file!==root&&!file.startsWith(root+path.sep)){res.writeHead(403);return res.end('Forbidden');}fs.readFile(file,(err,data)=>{if(err){res.writeHead(404);return res.end('Not found');}res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(data);});}catch{res.writeHead(400);res.end('Bad request');}});
let port=Number(process.env.PORT||8877);
server.on('error',e=>{if(e.code==='EADDRINUSE'&&port<8900){port++;server.listen(port,'127.0.0.1');}else{console.error(e.message);process.exitCode=1;}});
server.on('listening',()=>{const url=`http://127.0.0.1:${port}`;console.log(`Naiwa Studio: ${url}`);if(process.argv.includes('--open')){if(process.platform==='win32')execFile('cmd',['/c','start','',url]);else if(process.platform==='darwin')execFile('open',[url]);else execFile('xdg-open',[url]);}});
server.listen(port,'127.0.0.1');
