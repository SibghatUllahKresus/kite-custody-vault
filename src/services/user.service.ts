import { PostgresClient } from '../storage/postgres.client';
import { v4 as uuidv4 } from 'uuid';

export class UserService {
  private postgres: PostgresClient;

  constructor() {
    this.postgres = new PostgresClient();
  }

  /**
   * Create user in organization
   * - If user exists in same org: throw error
   * - If user exists in different org: allowed (separate user_id per org)
   */
  async createUser(email: string, organizationId: string): Promise<{
    userId: string;
    email: string;
    organizationId: string;
    createdAt: string;
    updatedAt: string;
  }> {
    // Ensure no duplicate within the same organization
    const existingInOrg = await this.postgres.getUserByEmailAndOrganization(email, organizationId);

    if (existingInOrg) {
      throw new Error(`User with email ${email} already exists in this organization`);
    }

    const userId = uuidv4();
    await this.postgres.storeUser(userId, organizationId, email, ''); // No password needed

    const newUser = await this.postgres.getUserByEmailAndOrganization(email, organizationId);
    return {
      userId: newUser!.user_id,
      email: newUser!.email,
      organizationId: newUser!.organization_id,
      createdAt: newUser!.created_at,
      updatedAt: newUser!.updated_at,
    };
  }

  /**
   * Ensure user exists in organization (create if not exists)
   * Used by wallet creation to guarantee user is under an org
   */
  async ensureUser(email: string, organizationId: string): Promise<{
    userId: string;
    email: string;
    organizationId: string;
    createdAt: string;
    updatedAt: string;
  }> {
    const existingInOrg = await this.postgres.getUserByEmailAndOrganization(email, organizationId);
    if (existingInOrg) {
      return {
        userId: existingInOrg.user_id,
        email: existingInOrg.email,
        organizationId: existingInOrg.organization_id,
        createdAt: existingInOrg.created_at,
        updatedAt: existingInOrg.updated_at,
      };
    }

    return this.createUser(email, organizationId);
  }

  /**
   * Get user by email within an organization
   */
  async getUserByEmail(email: string, organizationId: string): Promise<{
    userId: string;
    email: string;
    organizationId: string;
    createdAt: string;
    updatedAt: string;
  } | null> {
    const user = await this.postgres.getUserByEmailAndOrganization(email, organizationId);
    if (!user) {
      return null;
    }

    return {
      userId: user.user_id,
      email: user.email,
      organizationId: user.organization_id,
      createdAt: user.created_at,
      updatedAt: user.updated_at,
    };
  }

  /**
   * List users in an organization
   */
  async listUsersByOrganization(organizationId: string): Promise<Array<{
    userId: string;
    email: string;
    organizationId: string;
    createdAt: string;
    updatedAt: string;
  }>> {
    const users = await this.postgres.getUsersByOrganization(organizationId);
    return users.map(user => ({
      userId: user.user_id,
      email: user.email,
      organizationId: user.organization_id,
      createdAt: user.created_at,
      updatedAt: user.updated_at,
    }));
  }
}
