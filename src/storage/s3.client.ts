import { S3Client as AWSS3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { config } from '../config';
import { KMSService } from '../services/kms.service';

export class S3Client {
  private client: AWSS3Client;
  private kms: KMSService;

  constructor() {
    this.client = new AWSS3Client({
      region: config.aws.region,
      credentials: {
        accessKeyId: config.aws.accessKeyId,
        secretAccessKey: config.aws.secretAccessKey,
      },
    });
    this.kms = new KMSService();
  }

  /**
   * Store shard 3 in S3 (encrypted with KMS key 3)
   */
  async storeShard(walletId: string, shard: string, organizationId: string): Promise<void> {
    // Encrypt shard using KMS key 3
    const encryptedShard = await this.kms.encryptShard3(shard);

    const key = `${config.s3.shardPrefix}${organizationId}/${walletId}/shard3.json`;
    const metadata = {
      walletId,
      organizationId,
      shardIndex: 3,
      createdAt: new Date().toISOString(),
    };

    const body = JSON.stringify({
      ...metadata,
      shard: encryptedShard, // Store encrypted shard
    });

    await this.client.send(
      new PutObjectCommand({
        Bucket: config.s3.bucketName,
        Key: key,
        Body: body,
        ContentType: 'application/json',
        ServerSideEncryption: 'AES256',
      })
    );
  }

  /**
   * Retrieve shard 3 from S3 (decrypted)
   */
  async getShard(walletId: string, organizationId: string): Promise<string | null> {
    const key = `${config.s3.shardPrefix}${organizationId}/${walletId}/shard3.json`;

    try {
      const result = await this.client.send(
        new GetObjectCommand({
          Bucket: config.s3.bucketName,
          Key: key,
        })
      );

      if (!result.Body) {
        return null;
      }

      const bodyString = await result.Body.transformToString();
      const data = JSON.parse(bodyString);
      
      if (!data.shard) {
        return null;
      }

      // Decrypt shard using KMS key 3
      const decryptedShard = await this.kms.decryptShard3(data.shard);
      return decryptedShard;
    } catch (error: any) {
      if (error.name === 'NoSuchKey' || error.$metadata?.httpStatusCode === 404) {
        return null;
      }
      throw error;
    }
  }
}
