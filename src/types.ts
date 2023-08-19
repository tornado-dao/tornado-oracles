import { BigNumber, BigNumberish, BytesLike } from 'ethers';
import { GasPriceKey } from '@tornado/gas-price-oracle/lib/services';
import { AvailableTokenSymbols } from '@tornado/tornado-config';

export type LegacyGasPriceKey = GasPriceKey;
// Gas Prices in WEI
export type GasPrice = { maxFeePerGas: BigNumberish; maxPriorityFeePerGas: BigNumberish } | { gasPrice: BigNumberish };
export type LegacyGasPrices = {
  [gasPriceType in LegacyGasPriceKey]: number;
};

export type TxType = 'user_withdrawal' | 'relayer_withdrawal' | 'other';

export interface TransactionData {
  to: string;
  from?: string;
  nonce?: number;
  gasLimit?: BigNumberish;
  gasPrice?: BigNumberish;
  data?: string;
  value: BigNumberish;
  chainId?: number;
  type?: number;
  maxFeePerGas?: BigNumberish;
  maxPriorityFeePerGas?: BigNumberish;
}

export interface ITornadoFeeOracle {
  getGas: (tx?: TransactionData, type?: TxType) => Promise<BigNumber>;
  getGasPrice: (type?: TxType, speed?: LegacyGasPriceKey, bumpPercent?: number) => Promise<GasPrice>;
  getGasPriceInHex: (type?: TxType, speed?: LegacyGasPriceKey, bumpPercent?: number) => Promise<string>;
  getGasLimit: (tx?: TransactionData, type?: TxType, bumpPercent?: number) => Promise<BigNumber>;
  calculateRefundInETH: () => Promise<BigNumber>;
  calculateWithdrawalFeeViaRelayer: (
    type: TxType,
    tx: TransactionData,
    relayerFeePercent: number,
    currency: AvailableTokenSymbols,
    amount: string,
    decimals: number,
    refund: BigNumberish,
    tokenPriceInEth?: BigNumberish,
  ) => Promise<BigNumber>;
}

export type WithdrawalData = {
  contract: string;
  proof: BytesLike;
  args: [BytesLike, BytesLike, string, string, BigNumberish, BigNumberish];
};
export type TornadoPoolInstance = {
  currency: AvailableTokenSymbols;
  amount: number;
  decimals: number;
};

export type TokenSymbol = 'dai' | 'cdai' | 'usdc' | 'usdt' | 'wbtc' | 'torn';
export type Token = {
  tokenAddress: string;
  symbol: TokenSymbol;
  decimals: number;
};
export type TokenPrices = { [tokenSymbol in TokenSymbol]?: BigNumberish };
