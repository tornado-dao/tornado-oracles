import type { BaseContract, Interface } from 'ethers';

export type Token = {
  tokenAddress: string;
  symbol: string;
  decimals: number;
};
export type TokenPrices = { [tokenSymbol in string]?: string };

export interface Call3 {
  contract?: BaseContract;
  address?: string;
  interface?: Interface;
  name: string;
  params?: any[];
  allowFailure?: boolean;
}

export interface gasOracleOptions {
  gasPriceOracle?: string;
  gasStationApi?: string;
}

export interface networkConfig {
  networkName: string;
  offchainOracleContract?: string;
  optimismL1FeeOracleAddress?: string;
  gasPriceOracleContract?: string;
  gasStationApi?: string;
  pollInterval: number;
}
