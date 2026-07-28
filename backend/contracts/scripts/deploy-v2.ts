import { ethers } from "hardhat";

async function main() {
  const networkName = process.env.DEPLOY_NETWORK ?? "hardhat";

  if (networkName === "hardhat") {
    console.log("==");
    console.log("Local hardhat test deployment");
    console.log("==");
  } else {
    console.log(`Deploying to target network: ${networkName}`);
    console.log(`RPC URL: ${ethers.provider._getConnection().url}`);
    console.log("==");
  }

  const GoldRaccoonVaultV2 = await ethers.getContractFactory("GoldRaccoonVaultV2");
  console.log("Deploying GoldRaccoonVaultV2...");
  const vault = await GoldRaccoonVaultV2.deploy();
  await vault.waitForDeployment();

  const address = await vault.getAddress();
  console.log(`GoldRaccoonVaultV2 deployed to ${address}`);

  const deployTx = vault.deploymentTransaction();
  const networkInfo = await ethers.provider.getNetwork();

  console.log("==");
  console.log("Deployment summary:");
  console.log(`  Network:       ${networkName} (chain ID: ${networkInfo.chainId})`);
  console.log(`  Contract:      GoldRaccoonVaultV2`);
  console.log(`  Address:       ${address}`);
  console.log(`  Deploy tx:     ${deployTx?.hash ?? "N/A"}`);
  console.log(`  Solidity:      0.8.24`);
  console.log(`  Version:       2`);
  console.log(`  Owner:         ${deployTx ? (await deployTx.wait())?.from : "N/A"}`);

  if (networkName !== "hardhat") {
    console.log("==");
    console.log("Next steps:");
    console.log(`  1. Verify the contract on ${networkName} block explorer`);
    console.log(`  2. Set owner address via authorizeAgent() after verification`);
    console.log(`  3. Record ${address} in frontend environment config`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
