import type { BigNumberish } from 'ethers';

export const isNode =
  !(
    (
      process as typeof process & {
        browser?: boolean;
      }
    ).browser
    // prettier-ignore
    // @ts-ignore
  ) && typeof globalThis.window === 'undefined';

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Example:
 *
 * amountInWei (0.1 ETH) * tokenDecimals (18) * tokenPriceInWei (0.0008) = 125 TOKEN
 */
export function convertETHToTokenAmount(
  amountInWei: BigNumberish,
  tokenPriceInWei: BigNumberish,
  tokenDecimals: number = 18,
): bigint {
  const tokenDecimalsMultiplier = BigInt(10 ** Number(tokenDecimals));
  return (BigInt(amountInWei) * tokenDecimalsMultiplier) / BigInt(tokenPriceInWei);
}
