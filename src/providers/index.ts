import type { Config } from '../config.ts';
import { CoingeckoProvider } from './coingecko.ts';
import { JupiterProvider } from './jupiter.ts';
import type { PoolDataProvider } from './types.ts';

export function makeProvider(cfg: Config): PoolDataProvider {
  switch (cfg.provider) {
    case 'jupiter':
      return new JupiterProvider();
    case 'coingecko':
      return new CoingeckoProvider(cfg.coingecko);
  }
}

export * from './types.ts';
export { CoingeckoProvider, JupiterProvider };
