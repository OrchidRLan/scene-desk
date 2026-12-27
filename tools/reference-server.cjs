const {McpServer}=require('@modelcontextprotocol/sdk/server/mcp.js');
const {StdioServerTransport}=require('@modelcontextprotocol/sdk/server/stdio.js');
const {z}=require('zod');
const server=new McpServer({name:'reference',version:'1.0.0'});
server.registerTool('label',{inputSchema:{ms:z.number().int().nonnegative()}},
  async({ms})=>({content:[{type:'text',text:'Position '+ms}]}));
server.connect(new StdioServerTransport()).catch(()=>{process.exitCode=1;});
