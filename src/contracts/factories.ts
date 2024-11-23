import { OptimismL1FeeOracleAbi__factory, OffchainOracleAbi__factory, MulticallAbi__factory } from './';
import {
  optimismL1FeeOracleAddress,
  offchainOracleAddress,
  multiCallAddress,
  sepoliaOffchainOracleAddress,
} from '../config';
import { Provider } from '@ethersproject/abstract-provider';
import { ChainId } from '../config';

export const getOptimismL1FeeOracle = (provider: Provider) => {
  return OptimismL1FeeOracleAbi__factory.connect(optimismL1FeeOracleAddress, provider);
};

export const getOffchainOracleContract = (provider: Provider, chainId?: ChainId) => {
  if (chainId === ChainId.SEPOLIA) {
    return OffchainOracleAbi__factory.connect(sepoliaOffchainOracleAddress, provider);
  }
  return OffchainOracleAbi__factory.connect(offchainOracleAddress, provider);
};

export const getMultiCallContract = (provider: Provider) => {
  return MulticallAbi__factory.connect(multiCallAddress, provider);
};
