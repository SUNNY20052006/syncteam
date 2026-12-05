#!/bin/sh
set -eu
umask 077
mkdir -p /run/mongo-key
printf '%s' "$MONGO_REPLICA_KEY" > /run/mongo-key/keyfile
chmod 400 /run/mongo-key/keyfile
chown -R mongodb:mongodb /run/mongo-key
exec docker-entrypoint.sh mongod --replSet rs0 --bind_ip_all --keyFile /run/mongo-key/keyfile
