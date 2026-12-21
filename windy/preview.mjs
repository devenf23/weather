import {createServer} from "node:http";
import {readFile} from "node:fs/promises";

// Serve only our compiled module, only on loopback.
createServer(async (req,res)=>{
  if(req.headers.host!=="127.0.0.1:9998"||req.url.split("?")[0]!=="/plugin.js"){
    res.writeHead(404).end();return;
  }
  res.setHeader("Access-Control-Allow-Origin","https://www.windy.com");
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Content-Type","text/javascript; charset=utf-8");
  if(req.method==="OPTIONS"){res.writeHead(204).end();return;}
  try{res.end(await readFile(new URL("./dist/plugin.js",import.meta.url)))}
  catch{res.writeHead(503).end("Build the plugin first")}
}).listen(9998,"127.0.0.1");
