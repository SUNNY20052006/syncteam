const admin = new Mongo('mongodb://mongo1:27017/?directConnection=true').getDB('admin');
await admin.auth(process.env.MONGO_INITDB_ROOT_USERNAME, process.env.MONGO_INITDB_ROOT_PASSWORD);
let initialized = false;
try {
  const status = await admin.runCommand({ replSetGetStatus: 1 });
  initialized = status.ok === 1;
  if (!initialized && status.code !== 94) throw new Error('Could not inspect MongoDB replication');
} catch (error) {
  if (error.code !== 94) throw error;
}
if (!initialized) {
  const result = await admin.runCommand({ replSetInitiate: {
    _id: 'rs0', members: [0, 1, 2].map((id) => ({ _id: id, host: `mongo${id + 1}:27017` })),
  } });
  if (!result.ok) throw new Error('Could not initialize MongoDB replica set');
}
for (let attempt = 0; attempt < 120; attempt++) {
  const state = await admin.runCommand({ replSetGetStatus: 1 });
  if (state.members?.some((member) => member.state === 1)) quit(0);
  await sleep(1000);
}
throw new Error('MongoDB election timed out');
