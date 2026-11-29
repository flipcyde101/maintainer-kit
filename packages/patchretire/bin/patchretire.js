import {open} from 'node:fs/promises';
import {evaluateSupersession} from '../src/core.js';
const args=process.argv.slice(2);
async function main(){
 if(args.length===1 && args[0]==='--help'){console.log('Usage: node bin/patchretire.js --input <UTF-8 JSON file>');return;}
 if(args.length===1 && args[0]==='--version'){console.log('0.1.0');return;}
 if(args.length!==2 || args[0]!=='--input' || !args[1]){console.error('Invalid usage');process.exitCode=2;return;}
 let handle;
 try {
  handle=await open(args[1],'r');
  const buffer=Buffer.alloc(1048577);let count=0;
  while(count<buffer.length){const r=await handle.read(buffer,count,buffer.length-count,null);if(!r.bytesRead)break;count+=r.bytesRead;}
  if(count>1048576)throw new TypeError('Invalid input');
  const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,count)));
  console.log(JSON.stringify(evaluateSupersession(value)));
 }catch(error){console.error(error instanceof TypeError || error instanceof SyntaxError || error.code?'Invalid input':'Unexpected runtime failure');process.exitCode=error instanceof TypeError || error instanceof SyntaxError || error.code?2:1;}
 finally{await handle?.close();}
}
main().catch(()=>{console.error('Unexpected runtime failure');process.exitCode=1;});
