import { ChainId } from './config';
import { TornadoFeeOracle } from './feeOracle';
import {
  ITornadoFeeOracle,
  TransactionData,
  TxType,
  LegacyGasPriceKey,
  GasPriceParams,
  GetWithdrawalFeeViaRelayerInput,
  HexadecimalStringifiedNumber,
} from './types';
import { bump } from './utils';
import { TornadoFeeOracleV5 } from './feeOracleV5';

/**
 * V6 version that would cover every available networks and relayers
 *
 * Ported from https://git.tornado.ws/tornadocontrib/tornado-core/src/branch/main/src/fees.ts and has been verified over time
 */
export class TornadoFeeOracleV6 extends TornadoFeeOracle implements ITornadoFeeOracle {
  private fallbackFeeOracle: TornadoFeeOracleV5;
  // Override value for BSC (Since old relayers use static value of 3.3 gwei)
  public overrideGasPrice?: GasPriceParams;

  public constructor(chainId: number, rpcUrl: string, overrideGasPrice?: GasPriceParams) {
    super(6, chainId, rpcUrl);

    this.fallbackFeeOracle = new TornadoFeeOracleV5(chainId, rpcUrl);
    this.overrideGasPrice = overrideGasPrice;
  }

  /**
   * Apply static 10% gasLimit premium as it wouldn't change across nodes or relayers
   */
  async getGasLimit(tx?: TransactionData, type: TxType = 'other', bumpPercent: number = 10): Promise<number> {
    if (!tx || Object.keys(tx).length === 0) return this.fallbackFeeOracle.getGasLimit(tx, type, bumpPercent);

    const fetchedGasLimit = await this.provider.estimateGas(tx);
    return bump(fetchedGasLimit, bumpPercent).toNumber();
  }

  /**
   * Apply static 50% gasPrice premium for EIP-1559 enabled networks
   *
   * Because Tornado Transactions are censored from block builders
   * it would take some time to be confirmed after when the transaction is broadcasted.
   *
   * We apply 50% premium to combat basefee spike (ethers.js uses 100% premium by default)
   * (Can spike 12.5% per block accoring to the EIP-1559 metrics https://metamask.io/1559/)
   */
  async getGasPriceParams(speed?: LegacyGasPriceKey, bumpPercent?: number): Promise<GasPriceParams> {
    if (this.overrideGasPrice) {
      return this.overrideGasPrice;
    }
    if (typeof bumpPercent === 'undefined') {
      bumpPercent = this.chainId === ChainId.BSC ? undefined : 50;
    }
    return super.getGasPriceParams(speed, bumpPercent);
  }

  /**
   * Apply 20% premium from the calculated fee from UI, applies 5% fee from relayer to prevent arbitrage from refund
   */
  async calculateWithdrawalFeeViaRelayer(
    params: GetWithdrawalFeeViaRelayerInput & { premium?: number },
  ): Promise<HexadecimalStringifiedNumber> {
    const fees = await super.calculateWithdrawalFeeViaRelayer(params);

    const premium = params.premium || (params.txType === 'user_withdrawal' ? 20 : 5);

    return bump(fees, premium).toHexString();
  }
}
