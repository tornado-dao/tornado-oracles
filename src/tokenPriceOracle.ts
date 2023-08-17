import { MultiCall } from './contracts/MulticallAbi';
import { Token, TokenPrices, TokenSymbol } from './types';
import { MulticallAbi, OffchainOracleAbi } from './contracts';
import { getMultiCallContract, getOffchainOracleContract } from './contracts/factories';
import { Provider } from '@ethersproject/abstract-provider';
import { ethers, BigNumber } from 'ethers';
import { defaultAbiCoder } from 'ethers/lib/utils';
import { instances, Instances } from '@tornado/tornado-config';
import { ChainId } from './config';

/**
 * Filter non-native tokens from Tornado instances config
 * @param instances Tornado instances from torn-token config ('@tornado/tornado-config' library)
 * @returns Array of non-native tokens
 */
function filterTokensFromTornadoInstances(instances: Instances): Token[] {
  const ethInstances = Object.values(instances[ChainId.MAINNET]);
  return ethInstances.filter((tokenInstance) => !!tokenInstance.tokenAddress) as Token[];
}

const tornToken: Token = {
  tokenAddress: '0x77777FeDdddFfC19Ff86DB637967013e6C6A116C',
  symbol: 'torn',
  decimals: 18,
};
const tornadoTokens = [tornToken, ...filterTokensFromTornadoInstances(instances)];

const defaultTokenPrices: TokenPrices = {
  cdai: '12143621157112',
  dai: '543174175301531',
  usdc: '543496781058130',
  usdt: '540358243246849',
  wbtc: '15944433090979762571',
  torn: '1683813509941878',
};

export class TokenPriceOracle {
  private oracle: OffchainOracleAbi;
  private multiCall: MulticallAbi;
  private provider: Provider;

  /**
   *
   * @param rpcUrl
   * @param tokens
   */
  constructor(
    rpcUrl: string,
    private tokens: Token[] = tornadoTokens,
  ) {
    this.provider = new ethers.providers.JsonRpcProvider(rpcUrl);
    this.oracle = getOffchainOracleContract(this.provider);
    this.multiCall = getMultiCallContract(this.provider);
  }

  /**
   * Prepare data for MultiCall contract
   * @param {Token[]} tokens Tokens array
   * @returns Valid structure to provide to MultiCall contract
   */
  prepareCallData(tokens: Token[] = this.tokens): MultiCall.CallStruct[] {
    return tokens.map((token) => ({
      to: this.oracle.address,
      data: this.oracle.interface.encodeFunctionData('getRateToEth', [token.tokenAddress, true]),
    }));
  }

  /**
   * Fetch actual tokens price rate to ETH from offchain oracles
   * @param {Token[]} tokens Token array
   * @returns {TokenPrices} Object with token price rate to ETH in WEI
   */
  async fetchPrices(tokens: Token[] = this.tokens): Promise<TokenPrices> {
    try {
      if (!tokens?.length) return {};

      const callData = this.prepareCallData(tokens);
      const { results, success } = await this.multiCall.multicall(callData);
      const prices: TokenPrices = {};

      for (let i = 0; i < results.length; i++) {
        const tokenSymbol = tokens[i].symbol.toLowerCase() as TokenSymbol;
        if (!success[i]) {
          if (defaultTokenPrices[tokenSymbol]) prices[tokenSymbol] = defaultTokenPrices[tokenSymbol];
          continue;
        }

        const decodedRate = defaultAbiCoder.decode(['uint256'], results[i]).toString();
        const tokenDecimals = BigNumber.from(10).pow(tokens[i].decimals);
        const ethDecimals = BigNumber.from(10).pow(18);
        const price = BigNumber.from(decodedRate).mul(tokenDecimals).div(ethDecimals);
        prices[tokenSymbol] = price.toString();
      }
      return prices;
    } catch (e) {
      console.error('Cannot get token prices, return default: ' + e);
      return defaultTokenPrices;
    }
  }
}
