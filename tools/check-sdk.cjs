const {StdioTools}=require('../bridge');
const assert=require('node:assert/strict');
(async()=>{
  const client=new StdioTools({command:process.execPath,args:[require.resolve('./reference-server.cjs')]});
  try{
    const tools=await client.connect();
    assert.deepEqual(tools.map(t=>t.name),['label']);
    assert.equal(await client.call('label',{ms:1234}),'Position 1234');
    await assert.rejects(client.call('label',{ms:-1}));
    console.log('Reference MCP server: listing, invocation and input rejection OK');
  }finally{client.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
