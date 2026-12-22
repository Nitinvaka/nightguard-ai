import {createServer} from 'vite';
import {fileURLToPath} from 'node:url';
import '../api/dist/index.js';

const root=fileURLToPath(new URL('.',import.meta.url));
try{
  const server=await createServer({root,server:{
    host:'127.0.0.1',port:5173,strictPort:true,open:process.argv.includes('--open')
  }});
  await server.listen();
  server.printUrls();
  console.log('Keep this window open. Press Ctrl+C to stop the dashboard and API.');
}catch(error){
  console.error(error);
  process.exit(1);
}
