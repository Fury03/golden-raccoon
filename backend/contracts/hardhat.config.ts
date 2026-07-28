import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
      evmVersion: "cancun",
      viaIR: true,
      metadata: {
        // Deterministic bytecode via bytecodeHash
        bytecodeHash: "ipfs",
      },
    },
  },
  networks: {
    hardhat: {},
    goat: {
      url: process.env.GOAT_RPC_URL ?? "https://rpc.goat.network",
      accounts: process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [],
    },
    "goat-testnet": {
      url: process.env.GOAT_TESTNET_RPC_URL ?? "",
      accounts: process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [],
    },
  },
  etherscan: {
    apiKey: {
      goat: process.env.GOATSCAN_API_KEY ?? "",
    },
    customChains: [
      {
        network: "goat",
        chainId: 48816,
        urls: {
          apiURL: "https://explorer.goat.network/api",
          browserURL: "https://explorer.goat.network",
        },
      },
    ],
  },
};

export default config;
