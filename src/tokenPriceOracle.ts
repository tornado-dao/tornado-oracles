import { Provider, parseEther } from 'ethers';
import { Multicall, Multicall__factory, OffchainOracle, OffchainOracle__factory } from './contracts';
import { ChainIdType, multiCallAddress } from './constants';
import { multicall } from './multicall';
import { getProvider } from './providers';
import { Token, TokenPrices, networkConfig } from './types';

export class TokenPriceOracle {
  oracle?: OffchainOracle;
  multicall: Multicall;
  provider: Provider;

  constructor(netId: ChainIdType, rpcUrl: string, config: networkConfig) {
    const { offchainOracleContract } = config;

    this.provider = getProvider(netId, rpcUrl, config);
    this.multicall = Multicall__factory.connect(multiCallAddress, this.provider);

    if (offchainOracleContract) {
      this.oracle = OffchainOracle__factory.connect(offchainOracleContract, this.provider);
    }
  }

  async fetchPrices(tokens: Token[]): Promise<TokenPrices> {
    // setup mock price for testnets
    if (!this.oracle) {
      return new Promise((resolve) =>
        resolve(
          tokens.reduce((acc, _, index) => {
            acc[tokens[index].symbol] = parseEther('0.0001').toString();
            return acc;
          }, {} as TokenPrices),
        ),
      );
    }

    const prices = (await multicall(
      this.multicall,
      tokens.map(({ tokenAddress }) => ({
        contract: this.oracle,
        name: 'getRateToEth',
        params: [tokenAddress, true],
      })),
    )) as bigint[];

    return prices.reduce((acc, price, index) => {
      const tokenPriceInwei = (price * BigInt(10 ** tokens[index].decimals)) / BigInt(10 ** 18);

      acc[tokens[index].symbol.toLowerCase()] = tokenPriceInwei.toString();

      return acc;
    }, {} as TokenPrices);
  }
}
