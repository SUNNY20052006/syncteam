db = db.getSiblingDB('syncteam');
db.createUser({
  user: 'syncteam',
  pwd: process.env.MONGO_APP_PASSWORD,
  roles: [{ role: 'readWrite', db: 'syncteam' }],
});
