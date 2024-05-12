import { JsonRpcProvider, Network, parseUnits, FetchUrlFeeDataNetworkPlugin, EnsPlugin, GasCostPlugin } from 'ethers';
import { GasPriceOracle, GasPriceOracle__factory, Multicall, Multicall__factory } from './contracts';
import { ENS_CHAINS, ChainIdType, multiCallAddress, POLYGON_GAS_STATION } from './constants';
import { multicall } from './multicall';
import type { networkConfig, gasOracleOptions } from './types';
import { isNode } from './utils';

// caching to improve performance
const oracleMapper = new Map();
const multicallMapper = new Map();

export function getGasOraclePlugin(networkKey: string, gasOracleOptions?: gasOracleOptions) {
  const gasStationApi = gasOracleOptions?.gasStationApi || POLYGON_GAS_STATION;

  return new FetchUrlFeeDataNetworkPlugin(gasStationApi, async (fetchFeeData, provider, request) => {
    if (!oracleMapper.has(networkKey)) {
      oracleMapper.set(
        networkKey,
        GasPriceOracle__factory.connect(gasOracleOptions?.gasPriceOracle as string, provider),
      );
    }
    if (!multicallMapper.has(networkKey)) {
      multicallMapper.set(networkKey, Multicall__factory.connect(multiCallAddress, provider));
    }
    const Oracle = oracleMapper.get(networkKey) as GasPriceOracle;
    const Multicall = multicallMapper.get(networkKey) as Multicall;

    const [timestamp, heartbeat, feePerGas, priorityFeePerGas] = await multicall(Multicall, [
      {
        contract: Oracle,
        name: 'timestamp',
      },
      {
        contract: Oracle,
        name: 'heartbeat',
      },
      {
        contract: Oracle,
        name: 'maxFeePerGas',
      },
      {
        contract: Oracle,
        name: 'maxPriorityFeePerGas',
      },
    ]);

    const isOutdated = Number(timestamp) <= Date.now() / 1000 - Number(heartbeat);

    if (!isOutdated) {
      const maxPriorityFeePerGas = (priorityFeePerGas * BigInt(13)) / BigInt(10);
      const maxFeePerGas = feePerGas * BigInt(2) + maxPriorityFeePerGas;

      return {
        gasPrice: maxFeePerGas,
        maxFeePerGas,
        maxPriorityFeePerGas,
      };
    }

    if (isNode) {
      // Prevent Cloudflare from blocking our request in node.js
      request.setHeader('User-Agent', 'ethers');
    }

    const [
      {
        bodyJson: { fast },
      },
      { gasPrice },
    ] = await Promise.all([request.send(), fetchFeeData()]);

    return {
      gasPrice,
      maxFeePerGas: parseUnits(`${fast.maxFee}`, 9),
      maxPriorityFeePerGas: parseUnits(`${fast.maxPriorityFee}`, 9),
    };
  });
}

export function getProvider(netId: ChainIdType, rpcUrl: string, config: networkConfig): JsonRpcProvider {
  const { networkName, gasPriceOracleContract, gasStationApi, pollInterval } = config;
  const hasEns = ENS_CHAINS.includes(netId);

  const staticNetwork = new Network(networkName, netId);
  if (hasEns) {
    staticNetwork.attachPlugin(new EnsPlugin(null, Number(netId)));
  }

  staticNetwork.attachPlugin(new GasCostPlugin());

  if (gasPriceOracleContract) {
    staticNetwork.attachPlugin(
      getGasOraclePlugin(`${netId}_${rpcUrl}`, {
        gasPriceOracle: gasPriceOracleContract,
        gasStationApi,
      }),
    );
  }

  const provider = new JsonRpcProvider(rpcUrl, staticNetwork, {
    staticNetwork,
  });

  provider.pollingInterval = pollInterval * 1000;

  return provider;
}
