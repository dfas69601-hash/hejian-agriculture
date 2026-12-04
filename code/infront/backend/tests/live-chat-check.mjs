import '../src/config.mjs';
import { askDeepSeek } from '../src/chat.mjs';
try {
 const response = await askDeepSeek({ question:'番茄在结果期叶片发黄时应先检查什么？', context:{plotId:'',crop:'番茄',stage:'结果期',detectedDiseases:[]}, history:[] });
 console.log(JSON.stringify({ok:true,model:process.env.DEEPSEEK_MODEL,answer:response.answer}));
} catch (error) { console.log(JSON.stringify({ok:false,status:error.status,message:error.message})); process.exitCode=1; }
