export enum ChainId {
  MAINNET = 1,
  BSC = 56,
  XDAI = 100,
  POLYGON = 137,
  OPTIMISM = 10,
  ARBITRUM = 42161,
  AVAX = 43114,
  SEPOLIA = 11155111,
}

export type ChainIdType = ChainId | number;

export const ENS_CHAINS = [ChainId.MAINNET, ChainId.SEPOLIA];

export const multiCallAddress = '0xcA11bde05977b3631167028862bE2a173976CA11';

export const POLYGON_GAS_STATION = 'https://gasstation.polygon.technology/v2';
