import { GasPriceOracle } from '@tornado/gas-price-oracle';
import { BigNumber, BigNumberish, ethers } from 'ethers';
import { parseUnits } from 'ethers/lib/utils';
import {
  TransactionData,
  TxType,
  ITornadoFeeOracle,
  LegacyGasPriceKey,
  GasPriceParams,
  GetGasParamsRes,
  HexadecimalStringifiedNumber,
} from './types';
import { JsonRpcProvider } from '@ethersproject/providers';
import { ChainId, defaultGasPrices, defaultInstanceTokensGasLimit, InstanceTokenSymbol } from './config';
import { bump, calculateGasPriceInWei, convertETHToToken, fromGweiToWeiHex, serializeTx } from './utils';
import { getOptimismL1FeeOracle } from './contracts/factories';
import { AvailableTokenSymbols } from '@tornado/tornado-config';

export abstract class TornadoFeeOracle implements ITornadoFeeOracle {
  protected provider: JsonRpcProvider;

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
   * @returns {Promise<HexadecimalStringifiedNumber>} Fee in WEI (MATIC), '0' if chain is not Optimism
   */
  async fetchL1OptimismFee(tx?: TransactionData): Promise<HexadecimalStringifiedNumber> {
    if (this.chainId != ChainId.OPTIMISM) return BigNumber.from(0).toHexString();

    const optimismL1FeeOracle = getOptimismL1FeeOracle(this.provider);
    const l1Fee = await optimismL1FeeOracle.getL1Fee(serializeTx(tx));

    return l1Fee.toHexString();
  }

  /**
   * Estimate gas price, gas limit and l1Fee for sidechain (if exists)
   * @param {TransactionData} [tx] Transaction data in web3 / ethers format
   * @param {TxType} [txType=other] Tornado transaction type: withdrawal by user, withdrawal by relayer or 'other'
   * @param {number} [bumpGasLimitPercent] Gas limit bump percent to prioritize transaction (recenlty used)
   * @param {number} [bumpGasPricePercent] Gas price bump percent to prioritize transaction (rarely used)
   * @param {LegacyGasPriceKey} [speed=fast] Preferred transaction speed, if uses legacy gas (before EIP-1559)
   * @returns {Promise<GetGasParamsRes>} Object with fields 'gasPrice', 'gasLimit' and 'l1Fee'
   */
  async getGasParams(
    tx?: TransactionData,
    txType: TxType = 'other',
    bumpGasLimitPercent?: number,
    bumpGasPricePercent?: number,
    speed: LegacyGasPriceKey = 'fast',
  ): Promise<GetGasParamsRes> {
    const [gasPrice, gasLimit, l1Fee] = await Promise.all([
      this.getGasPrice(txType, speed, bumpGasPricePercent),
      this.getGasLimit(tx, txType, bumpGasLimitPercent),
      this.fetchL1OptimismFee(tx),
    ]);

    return { gasLimit, gasPrice, l1Fee };
  }

  /**
   * Estimates next block gas for signed, unsigned or incomplete Tornado transaction
   * @param {TransactionData} [tx] Transaction data in web3 / ethers format
   * @param {TxType} [txType=other] Tornado transaction type: withdrawal by user, withdrawal by relayer or 'other'
   * @param {number} [bumpGasLimitPercent] Gas limit bump percent to prioritize transaction (recenlty used)
   * @param {number} [bumpGasPricePercent] Gas price bump percent to prioritize transaction (rarely used)
   * @param {LegacyGasPriceKey} [speed=fast] Preferred transaction speed, if uses legacy gas (before EIP-1559)
   * @returns {Promise<HexadecimalStringifiedNumber>} Gas value in WEI (hex-format)
   */
  async getGas(
    tx?: TransactionData,
    txType: TxType = 'other',
    bumpGasLimitPercent?: number,
    bumpGasPricePercent?: number,
    speed: LegacyGasPriceKey = 'fast',
  ): Promise<HexadecimalStringifiedNumber> {
    const { gasPrice, gasLimit, l1Fee } = await this.getGasParams(
      tx,
      txType,
      bumpGasLimitPercent,
      bumpGasPricePercent,
      speed,
    );
    const gas = BigNumber.from(gasPrice).mul(gasLimit).add(l1Fee);

    return gas.toHexString();
  }

  /**
   * Estimate next block gas price
   * @param {TxType} type Tornado transaction type (to select correct default bump percent)
   * @param {LegacyGasPriceKey} [speed=fast] Preferred transaction speed, if uses legacy gas (before EIP-1559)
   * @param {number} [bumpPercent=0] Gas bump percent to prioritize transaction
   * @returns {Promise<GasPriceParams>} Estimated gas price info in WEI (hexed) - legacy object with gasPrice property or
   * EIP-1559 object with maxFeePerGas and maxPriorityFeePerGas properties
   */
  async getGasPriceParams(
    type: TxType = 'other',
    speed: LegacyGasPriceKey = 'fast',
    bumpPercent: number = 0,
  ): Promise<GasPriceParams> {
    try {
      return await this.oracle.getTxGasParams({ legacySpeed: speed, bumpPercent });
    } catch (e) {
      return { gasPrice: bump(fromGweiToWeiHex(defaultGasPrices[this.chainId][speed]), bumpPercent).toHexString() };
    }
  }

  /**
   * Estimate next block gas price
   * @param {TxType} type Tornado transaction type (to select correct default bump percent)
   * @param {LegacyGasPriceKey} speed Preferred transaction speed, if uses legacy gas (before EIP-1559)
   * @param {number} bumpPercent Gas bump percent to prioritize transaction
   * @returns {Promise<HexadecimalStringifiedNumber>} Gas price in WEI (hex string)
   */
  async getGasPrice(
    type: TxType = 'other',
    speed: LegacyGasPriceKey = 'fast',
    bumpPercent: number = 0,
  ): Promise<HexadecimalStringifiedNumber> {
    const gasPriceParams = await this.getGasPriceParams(type, speed, bumpPercent);
    return calculateGasPriceInWei(gasPriceParams).toHexString();
  }

  /**
   * Estimates gas limit for transaction (or basic gas limit, if no tx data provided)
   * @param {TransactionData} tx Transaction data (object in web3 / ethers format)
   * @param {TxType} type Tornado transaction type: withdrawal by user, withdrawal by relayer, relayer fee check or 'other'
   * @param {number} bumpPercent Gas bump percent to prioritize transaction
   * @returns {Promise<number>} Gas limit
   */
  abstract getGasLimit(tx?: TransactionData, type?: TxType, bumpPercent?: number): Promise<number>;

  /**
   * If user withdraw non-native tokens on ETH or Goerli, we need to calculate refund value:
   * if the withdrawal is successful, this amount will be returned to the user after the transfer to the relayer,
   * and if the relayer pays a commission and the transfer of tokens fails, this commission will remain to the relayer.
   *
   * Refund needed that recipient can use tokens after withdrawal (covers gas fee for send/swap)
   * @param {InstanceTokenSymbol} tokenSymbol Withdrawal token (currency) symbol - for example, 'dai'
   * @returns {Promise<HexadecimalStringifiedNumber>} Refund amount in WEI (in hex format)
   */
  async calculateRefundInETH(tokenSymbol: InstanceTokenSymbol): Promise<HexadecimalStringifiedNumber> {
    // In Tornado we need to calculate refund only on user side, relayer get refund value in proof
    const gasPrice = await this.getGasPrice();
    const gasLimit = defaultInstanceTokensGasLimit[tokenSymbol];
    return BigNumber.from(gasPrice).mul(gasLimit).mul(2).toHexString();
  }

  /**
   * Get refund amount on ETH or Goerli in non-native token
   * @param {BigNumberish} tokenPriceInEth Token price in WEI in native currency
   * @param {HexadecimalStringifiedNumber | number} tokenDecimals Token (currency) decimals
   * @param {InstanceTokenSymbol} tokenSymbol Withdrawal token (currency) symbol - for example, 'dai'
   * @returns {Promise<HexadecimalStringifiedNumber>} Refund amount in WEI in selected token (hexed number)
   */
  async calculateRefundInToken(
    tokenPriceInEth: BigNumberish,
    tokenDecimals: HexadecimalStringifiedNumber | number,
    tokenSymbol: InstanceTokenSymbol,
  ): Promise<HexadecimalStringifiedNumber> {
    const refundInEth = await this.calculateRefundInETH(tokenSymbol);
    return convertETHToToken(refundInEth, tokenDecimals, tokenPriceInEth).toHexString();
  }

  /**
   * Estimates fee for withdrawal via relayer depending on type: gas bump percent is bigger, if it calculates by user,
   * so that the real commission from the relayer side is a little less,
   * in order to the relayer can send a transaction without fear that he will go into the red
   * @param {TxType} type Tornado transaction type: withdrawal costs calculation from user side or from relayer side
   * @param {TransactionData} tx Transaction data (object in web3 / ethers format)
   * @param {number} relayerFeePercent Relayer fee percent from the transaction amount (for example, 0.15 for BNB or 0.4 for ETH Mainnet)
   * @param {AvailableTokenSymbols | Uppercase<AvailableTokenSymbols>} currency Currency symbol
   * @param {number | HexadecimalStringifiedNumber } amount Withdrawal amount in selected currency
   * @param {number | HexadecimalStringifiedNumber } decimals Token (currency) decimals
   * @param {BigNumberish} [refundInEth=0] Refund in ETH, if withdrawed other tokens on Mainnet (not ETH)
   * @param {BigNumberish} [tokenPriceInEth] If withdrawing other token on Mainnet or Goerli, need to provide token price in ETH (in WEI)
   * @returns {Promise<HexadecimalStringifiedNumber>} Fee in WEI (hexed string)
   */
  async calculateWithdrawalFeeViaRelayer(
    type: TxType,
    tx: TransactionData,
    relayerFeePercent: number,
    currency: AvailableTokenSymbols | Uppercase<AvailableTokenSymbols>,
    amount: HexadecimalStringifiedNumber | number,
    decimals: HexadecimalStringifiedNumber | number,
    refundInEth: BigNumberish = 0,
    tokenPriceInEth?: BigNumberish,
  ): Promise<HexadecimalStringifiedNumber> {
    const gasCosts = BigNumber.from(await this.getGas(tx, type));

    const relayerFee = parseUnits(amount.toString(), decimals)
      .mul(`${Math.floor(relayerFeePercent * 1e10)}`)
      .div(`${100 * 1e10}`);

    if ((this.chainId === ChainId.MAINNET || this.chainId === ChainId.GOERLI) && currency.toLowerCase() != 'eth') {
      if (!tokenPriceInEth) {
        console.error('Token price is required argument, if not native chain token is withdrawed');
        return '0';
      }

      const feeInEth = gasCosts.add(refundInEth);
      return convertETHToToken(feeInEth, decimals, tokenPriceInEth).add(relayerFee).toHexString();
    }

    return gasCosts.add(relayerFee).toHexString();
  }
}
