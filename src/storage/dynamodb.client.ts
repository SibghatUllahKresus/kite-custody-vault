import { DynamoDBClient as AWSDynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, GetCommand } from '@aws-sdk/lib-dynamodb';
import { config } from '../config';
import { KMSService } from '../services/kms.service';

export class DynamoDBClient {
  private client: DynamoDBDocumentClient;
  private kms: KMSService;

  constructor() {
    const dynamoClient = new AWSDynamoDBClient({
      region: config.aws.region,
      credentials: {
        accessKeyId: config.aws.accessKeyId,
        secretAccessKey: config.aws.secretAccessKey,
      },
    });

    this.client = DynamoDBDocumentClient.from(dynamoClient);
    this.kms = new KMSService();
  }

  /**
   * Store a shard in DynamoDB (encrypted with KMS key 1)
   */
  async storeShard(walletId: string, shard: string, organizationId: string): Promise<void> {
    // Encrypt shard using KMS key 1
    const encryptedShard = await this.kms.encryptShard1(shard);

    await this.client.send(
      new PutCommand({
        TableName: config.dynamodb.tableShards,
        Item: {
          userId: walletId, // If table requires userId as PK
          walletId,
          shardIndex: 1, // DynamoDB stores shard 1
          shard: encryptedShard, // Store encrypted shard
          organizationId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      })
    );
  }

  /**
   * Retrieve a shard from DynamoDB (decrypted)
   */
  async getShard(walletId: string): Promise<string | null> {
    const result = await this.client.send(
      new GetCommand({
        TableName: config.dynamodb.tableShards,
        Key: {
          userId: walletId, // If table uses userId as PK
        },
      })
    );

    if (!result.Item?.shard) {
      return null;
    }

    // Decrypt shard using KMS key 1
    const decryptedShard = await this.kms.decryptShard1(result.Item.shard);
    return decryptedShard;
  }

}
