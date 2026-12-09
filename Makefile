# TwinSeal. Run `make help` for the list.
SHELL := /bin/bash
.DEFAULT_GOAL := help

AEVUM_RPC ?= https://rpc-test.qday.info
LOCAL_RPC ?= http://127.0.0.1:8545

.PHONY: help install build test anvil deploy-local deploy-aevum e2e stress dev

help: ## Show this list
	@grep -E '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  \033[36mmake %-13s\033[0m %s\n", $$1, $$2}'

install: ## Fetch Solidity libs and JS packages
	git submodule update --init --recursive
	pnpm install

build: ## Compile the vault and the ML-DSA-65 verifier, and check both are Shanghai-safe
	cd contracts && forge build
	cd contracts/lib/ETHDILITHIUM && forge build
	node tools/check-shanghai.mjs contracts/out
	node tools/check-shanghai.mjs contracts/lib/ETHDILITHIUM/out

test: ## Vault unit tests (local, no network)
	cd contracts && forge test -vv

anvil: ## Local chain (31337) with Aevum's EVM rules and room for the verifier
	anvil --hardfork shanghai --gas-limit 30000000 --code-size-limit 24576

deploy-local: ## Deploy to `make anvil`, set up the demo, write the web app's config
	RPC_URL=$(LOCAL_RPC) pnpm --filter @twinseal/pq run deploy
	RPC_URL=$(LOCAL_RPC) pnpm --filter @twinseal/pq setup-demo
	pnpm --filter @twinseal/pq web-env

deploy-aevum: ## Deploy to Aevum testnet. Needs DEPLOYER_PRIVATE_KEY and AGENT_PRIVATE_KEY (TEST wallets) in .env
	RPC_URL=$(AEVUM_RPC) pnpm --filter @twinseal/pq check-wallets
	RPC_URL=$(AEVUM_RPC) pnpm --filter @twinseal/pq run deploy
	RPC_URL=$(AEVUM_RPC) pnpm --filter @twinseal/pq setup-demo
	pnpm --filter @twinseal/pq web-env

e2e: ## Full flow on `make anvil` with real ML-DSA-65 signatures; prints the gas of each step
	RPC_URL=$(LOCAL_RPC) pnpm --filter @twinseal/pq e2e

stress: ## 20 visitors at once against `make dev` on the local chain: no mixed-up results, nothing left held
	RPC_URL=$(LOCAL_RPC) node tools/stress-demo.mjs 20 31337

dev: ## Start the web app on http://localhost:3000
	pnpm dev
