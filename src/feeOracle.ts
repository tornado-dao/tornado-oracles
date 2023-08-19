import { GasPriceOracle } from '@tornado/gas-price-oracle';
import { BigNumber, BigNumberish, ethers } from 'ethers';
import { parseUnits } from 'ethers/lib/utils';
import { TransactionData, TxType, ITornadoFeeOracle, GasPrice, LegacyGasPriceKey } from './types';
import { Provider } from '@ethersproject/abstract-provider';
import { ChainId, defaultGasPrices } from './config';
import { bump, calculateGasPriceInWei, fromGweiToWeiHex, serializeTx } from './utils';
import { getOptimismL1FeeOracle } from './contracts/factories';
import { AvailableTokenSymbols } from '@tornado/tornado-config';

export abstract class TornadoFeeOracle implements ITornadoFeeOracle {
  protected provider: Provider;

  public constructor(
    protected chainId: ChainId,
    rpcUrl: string,
    protected oracle: GasPriceOracle,
  ) {
    this.provider = new ethers.providers.JsonRpcProvider(rpcUrl);
  }

  /**
   * Because Optimism transaction published on Mainnet, for each OP transaction we need to calculate L1 security fee:
   * https://community.optimism.io/docs/developers/build/transaction-fees/#priority-fee
   * @param {TransactionData} tx Transaction data to estimate L1 additional fee
   * @returns Fee in WEI (MATIC)
   */
  private async fetchL1OptimismFee(tx?: TransactionData): Promise<BigNumber> {
    if (this.chainId != ChainId.OPTIMISM) return BigNumber.from(0);

    const optimismL1FeeOracle = getOptimismL1FeeOracle(this.provider);

    return await optimismL1FeeOracle.getL1Fee(serializeTx(tx));
  }

  /**
   * Estimates next block gas for signed, unsigned or incomplete Tornado transaction
   * @param {TransactionData} tx Transaction data in web3 / ethers format
   * @param {TxType} type Tornado transaction type: withdrawal by user, withdrawal by relayer or 'other'
   * @param {LegacyGasPriceKey} speed Preferred transaction speed, if uses legacy gas (before EIP-1559)
   * @returns {Promise<string>} Gas value in WEI (hex-format)
   */
  public async getGas(
    tx?: TransactionData,
    type: TxType = 'other',
    speed: LegacyGasPriceKey = 'fast',
  ): Promise<BigNumber> {
    const gasPrice = await this.getGasPrice(type, speed);
    let gas = BigNumber.from(0);
    gas = gas.add(calculateGasPriceInWei(gasPrice));
    if (tx) tx = Object.assign(tx, { gasPrice });
    gas = gas.mul(await this.getGasLimit(tx, type));
    if (this.chainId === ChainId.OPTIMISM) gas = gas.add(await this.fetchL1OptimismFee(tx));

    return gas;
  }

  /**
   * Estimate next block gas price
   * @param {TxType} type Tornado transaction type (to select correct default bump percent)
   * @param {LegacyGasPriceKey} speed Preferred transaction speed, if uses legacy gas (before EIP-1559)
   * @param {number} bumpPercent Gas bump percent to prioritize transaction
   * @returns {Promise<GasPrice>} Estimated gas price info in WEI (hexed) - legacy object with gasPrice property or EIP-1559 object with maxFeePerGas
   *  and maxPriorityFeePerGas properties
   */
  async getGasPrice(
    type: TxType = 'other',
    speed: LegacyGasPriceKey = 'fast',
    bumpPercent: number = 0,
  ): Promise<GasPrice> {
    try {
      return await this.oracle.getTxGasParams({ legacySpeed: speed, bumpPercent });
    } catch (e) {
      return { gasPrice: bump(fromGweiToWeiHex(defaultGasPrices[this.chainId][speed]), bumpPercent) };
    }
  }

  /**
   * Estimate next block gas price
   * @param {TxType} type Tornado transaction type (to select correct default bump percent)
   * @param {LegacyGasPriceKey} speed Preferred transaction speed, if uses legacy gas (before EIP-1559)
   * @param {number} bumpPercent Gas bump percent to prioritize transaction
   * @returns {Promise<string>} Gas price in WEI (hex string)
   */
  async getGasPriceInHex(
    type: TxType = 'other',
    speed: LegacyGasPriceKey = 'fast',
    bumpPercent: number = 0,
  ): Promise<string> {
    const gasPrice = await this.getGasPrice(type, speed, bumpPercent);
    return calculateGasPriceInWei(gasPrice).toHexString();
  }

  /**
   * Estimates gas limit for transaction (or basic gas limit, if no tx data provided)
   * @param {TransactionData} tx Transaction data (object in web3 / ethers format)
   * @param {TxType} type Tornado transaction type: withdrawal by user, withdrawal by relayer or 'other'
   * @returns {Promise<BigNumber>} Gas limit
   */
  abstract getGasLimit(tx?: TransactionData, type?: TxType): Promise<BigNumber>;

  /**
   * If user withdraw non-native tokens on ETH or Goerli, we need to calculate refund value:
   * if the withdrawal is successful, this amount will be returned to the user after the transfer to the relayer,
   * and if the relayer pays a commission and the transfer of tokens fails, this commission will remain to the relayer.
   *
   * Refund needed that recipient can use tokens after withdrawal (covers gas fee for send/swap)
   * @returns {Promise<BigNumber>} Refund amount
   */
  async calculateRefundInETH(): Promise<BigNumber> {
    return (await this.getGas()).mul(2);
  }

  /**
   * Estimates fee for withdrawal via relayer depending on type: gas bump percent is bigger, if it calculates by user,
   * so that the real commission from the relayer side is a little less,
   * in order to the relayer can send a transaction without fear that he will go into the red
   * @param {TxType} type Tornado transaction type: withdrawal costs calculation from user side or from relayer side
   * @param {TransactionData} tx Transaction data (object in web3 / ethers format)
   * @param {number} relayerFeePercent Relayer fee percent from the transaction amount (for example, 0.15 for BNB or 0.4 for ETH Mainnet)
   * @param {string} currency Currency symbol
   * @param {number} amount Withdrawal amount in selected currency
   * @param {number} decimals Token (currency) decimals
   * @param {BigNumberish} refund Refund in ETH, if withdrawed other tokens on Mainnet (not ETH)
   * @param {BigNumberish} tokenPriceInEth If withdrawing other token on Mainnet or Goerli, need to provide token price in ETH (in WEI)
   * @returns {Promise<BigNumber>} Fee in WEI
   */
  async calculateWithdrawalFeeViaRelayer(
    type: TxType,
    tx: TransactionData,
    relayerFeePercent: number,
    currency: AvailableTokenSymbols,
    amount: string,
    decimals: number,
    refund: BigNumberish = 0,
    tokenPriceInEth?: BigNumberish,
  ): Promise<BigNumber> {
    let withdrawalFee = BigNumber.from(0);
    const gasCosts = await this.getGas(tx, type);
    withdrawalFee = gasCosts;

    const relayerFee = parseUnits(amount, decimals)
      .mul(`${relayerFeePercent * 1e10}`)
      .div(`${100 * 1e10}`);

    if ((this.chainId === ChainId.MAINNET || this.chainId === ChainId.GOERLI) && currency.toLowerCase() != 'eth') {
      if (!tokenPriceInEth) {
        console.error('Token price is required argument, if not native chain token is withdrawed');
        return BigNumber.from(0);
      }
      const tokenDecimals = BigNumber.from(10).pow(decimals);
      return withdrawalFee.add(refund).mul(tokenDecimals).div(tokenPriceInEth).add(relayerFee);
    }

    return withdrawalFee.add(relayerFee);
  }
}
