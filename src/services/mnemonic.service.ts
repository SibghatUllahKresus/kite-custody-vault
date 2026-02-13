import { generateMnemonic, validateMnemonic } from 'bip39';
import { ShamirService } from './shamir.service';

/**
 * Mnemonic Service
 * Handles mnemonic generation and validation
 */
export class MnemonicService {
  /**
   * Generate a new 12-word mnemonic phrase
   * @returns Mnemonic phrase string
   */
  static generateMnemonic(): string {
    return generateMnemonic();
  }

  /**
   * Validate a mnemonic phrase
   * @param mnemonic - Mnemonic phrase to validate
   * @returns True if valid, false otherwise
   */
  static validateMnemonic(mnemonic: string): boolean {
    return validateMnemonic(mnemonic);
  }

  /**
   * Generate mnemonic and split into shards using Shamir Secret Sharing
   * @returns Object containing mnemonic and 3 shards (hex strings, not base64)
   * Note: We store as hex to avoid base64 roundtrip precision loss
   */
  static generateAndSplitMnemonic(): {
    mnemonic: string;
    shards: string[];
  } {
    const mnemonic = this.generateMnemonic();
    const shards = ShamirService.splitSecret(mnemonic);
    // Return hex strings directly (no base64 conversion to avoid precision loss)
    
    return {
      mnemonic,
      shards,
    };
  }
}
