// Only writes synthetic fixtures to the dedicated loopback QA database.
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const db = new PrismaClient({ datasourceUrl: "postgresql://tester@127.0.0.1:55472/postgres" });
async function run() {
  const ids = [];
  for (const name of ["Jade", "Iris", "Eli"]) {
    const data = { name, email: name.toLowerCase()+"@example.test", password: await bcrypt.hash("testing-QA-847",10),
      passcodeHash: await bcrypt.hash("3862",10), emailVerified: new Date(), username: "qa_"+name };
    ids.push((await db.user.upsert({where:{email:data.email},update:{},create:data})).id);
  }
  await db.conversation.upsert({where:{id:"qa-direct"},update:{},create:{
    id:"qa-direct",members:{create:ids.slice(0,2).map(userId=>({userId}))}
  }});
  const pair = { senderId: ids[0], receiverId: ids[1] };
  await db.contact.upsert({where:{senderId_receiverId:pair},update:{},create:{...pair,status:"ACCEPTED"}});
  await db.conversation.upsert({where:{id:"qa-group"},update:{},create:{
    id:"qa-group", isGroup:true, name:"Weekend plans",
    members:{create:ids.slice(0,2).map(userId=>({userId}))},
    messages:{create:ids.slice(0,2).map((senderId,i)=>({senderId,type:"CALL",content:i?"Missed video call":"Voice call"}))}
  }});
}
run().finally(()=>db.$disconnect());
