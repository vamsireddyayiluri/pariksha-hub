#!/bin/sh
# Creates the MinIO buckets ParikshaHub needs. Idempotent -- safe to re-run.
set -eu

mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD"

mc mb -p "local/$MINIO_BUCKET_SHEETS"
mc mb -p "local/$MINIO_BUCKET_ADMIT_CARDS"

mc anonymous set none "local/$MINIO_BUCKET_SHEETS"
mc anonymous set none "local/$MINIO_BUCKET_ADMIT_CARDS"

echo "MinIO buckets ready: $MINIO_BUCKET_SHEETS, $MINIO_BUCKET_ADMIT_CARDS"