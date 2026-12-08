# AWS development resources

These are the AWS resources behind a development run of A-Image. Everything is in **eu-north-1** and tagged `project=a-image`, `env=dev`. They're made by hand for now; Terraform takes over in roadmap step 5.

**Status: kept.** They stay up because A-Image will be hosted on AWS. Terraform will take them over in roadmap step 5 rather than recreate them.

## What exists

| Resource | Name | Why |
| --- | --- | --- |
| S3 bucket | `a-image-dev-images-<account>-eu-north-1-an` | Image files |
| SQS queue | `a-image-dev-jobs` | Generation jobs |
| SQS queue | `a-image-dev-jobs-dlq` | Jobs that failed five deliveries |
| KMS key | `alias/a-image-dev-logs` | Encrypts the access logs |
| CloudWatch log group | `/aws/vendedlogs/s3/<bucket>/S3_SERVER_ACCESS_LOGS` | Who touched which image, and when |
| S3 Tables integration | `aws-cloudwatch` table bucket | Lets Athena query the access logs with SQL |
| IAM role | `a-image-dev-cwlogs-s3tables` | Lets CloudWatch Logs write the access logs to S3 Tables |

Bedrock Nova Lite and Stability AI need no resources: they're called on demand.

## How they're secured

**Image bucket**
- All public access is blocked. Images are only ever served through presigned links that expire.
- Encrypted with S3-managed keys, with bucket keys on. Customer-provided keys (SSE-C) are blocked.
- A bucket policy refuses any request that isn't HTTPS.
- Versioning is on, so a bad delete can be undone. Old versions and failed uploads are cleaned up after a day, so deleted images don't stay around. This matters for POPIA and GDPR.
- Attribute-based access control (ABAC) is on, so access can be granted by tag.

**Access logs**
- S3 server access logs go to CloudWatch Logs through vended log delivery.
- They're encrypted with a customer-managed KMS key that rotates every year.
- The key policy only lets CloudWatch use it for this log group and for the S3 Tables copy.
- Logs are kept for 30 days. The S3 Tables copy follows the same retention.

**Queues**
- Both queues are encrypted with SQS-managed keys and refuse requests that aren't HTTPS.
- The main queue long-polls for 20 seconds and hides a job for 2 minutes while a worker has it.
- After 5 deliveries a job moves to the dead-letter queue, which keeps it for 14 days. The worker gives up after 3 attempts and marks the job failed, so only jobs it can't handle at all (malformed messages, crashes) reach the dead-letter queue.
- Only the jobs queue may use the dead-letter queue.

**S3 Tables integration role**
- Only CloudWatch Logs can assume it, and only for this project and this log group (`aws:SourceAccount` and `aws:SourceArn`).
- It can do one thing: `logs:integrateWithS3Table` on this log group.

## Querying the access logs

Logs reach the `aws-cloudwatch` table bucket under the `amazon_s3__server_access` namespace. Only logs from after the integration was created are there. Before querying with Athena, register the table buckets with the Glue Data Catalog and grant yourself `SELECT` and `DESCRIBE` in Lake Formation. Both are one-off steps in the console.

## Removing everything

Delete in this order, so nothing is left pointing at something that's gone:

1. Empty the bucket, including old versions, then delete it.
2. Delete the log delivery, the delivery source and the delivery destination.
3. Delete the S3 Tables integration, then the role.
4. Delete the log group and the two queues.
5. Schedule the KMS key for deletion (7 to 30 days).
