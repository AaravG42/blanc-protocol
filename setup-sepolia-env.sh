#!/bin/bash

echo "==================================="
echo "Sepolia Environment Setup Helper"
echo "==================================="
echo ""
echo "This script will help you set up environment variables for Sepolia testing."
echo ""

if [ -f "packages/hardhat/sepolia-accounts.json" ]; then
    echo "✅ Found sepolia-accounts.json"
    echo ""
    echo "Accounts from file:"
    cat packages/hardhat/sepolia-accounts.json | grep -E '"address"|"privateKey"|"index"' | head -20
    echo ""
    read -p "Use these accounts? (y/n): " use_file
    if [ "$use_file" = "y" ]; then
        echo ""
        echo "Exporting environment variables from sepolia-accounts.json..."
        echo ""
        
        export NETWORK=sepolia
        
        for i in 0 1 2 3 4 5; do
            key=$(cat packages/hardhat/sepolia-accounts.json | jq -r ".[$i].privateKey" 2>/dev/null)
            if [ "$key" != "null" ] && [ ! -z "$key" ]; then
                if [ $i -eq 0 ]; then
                    export DEPLOYER_PRIVATE_KEY=$key
                    export ORACLE_0_PRIVATE_KEY=$key
                    export MAKER_0_PRIVATE_KEY=$key
                    echo "export DEPLOYER_PRIVATE_KEY=$key"
                    echo "export ORACLE_0_PRIVATE_KEY=$key"
                    echo "export MAKER_0_PRIVATE_KEY=$key"
                else
                    export MAKER_${i}_PRIVATE_KEY=$key
                    if [ $i -le 3 ]; then
                        export ORACLE_${i}_PRIVATE_KEY=$key
                        echo "export ORACLE_${i}_PRIVATE_KEY=$key"
                    fi
                    echo "export MAKER_${i}_PRIVATE_KEY=$key"
                fi
            fi
        done
        
        echo ""
        echo "✅ Environment variables exported!"
        echo ""
        echo "To make them permanent, add to your .env.local file or run:"
        echo "  source setup-sepolia-env.sh"
        echo ""
        exit 0
    fi
fi

echo "Manual setup:"
echo ""
echo "1. Generate accounts first:"
echo "   cd packages/hardhat"
echo "   yarn hardhat run scripts/generateSepoliaAccounts.ts 6"
echo ""
echo "2. Or set manually:"
echo ""
read -p "Enter DEPLOYER_PRIVATE_KEY (or press Enter to skip): " deployer_key
if [ ! -z "$deployer_key" ]; then
    export DEPLOYER_PRIVATE_KEY=$deployer_key
    export ORACLE_0_PRIVATE_KEY=$deployer_key
    export MAKER_0_PRIVATE_KEY=$deployer_key
fi

for i in 1 2 3 4; do
    read -p "Enter MAKER_${i}_PRIVATE_KEY (or press Enter to skip): " maker_key
    if [ ! -z "$maker_key" ]; then
        export MAKER_${i}_PRIVATE_KEY=$maker_key
        if [ $i -le 3 ]; then
            export ORACLE_${i}_PRIVATE_KEY=$maker_key
        fi
    fi
done

export NETWORK=sepolia

echo ""
echo "✅ Environment variables set!"
echo ""
echo "Current exports:"
env | grep -E "NETWORK|DEPLOYER|ORACLE|MAKER" | sort
echo ""
echo "⚠️  These are only set in this shell session."
echo "   To make permanent, add to .env.local or your shell profile."

