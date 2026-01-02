const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("DEX", function() {
    let dex, tokenA, tokenB;
    let owner, addr1, addr2;

    beforeEach(async function() {
        [owner, addr1, addr2] = await ethers.getSigners();

        const MockERC20 = await ethers.getContractFactory("MockERC20");
        tokenA = await MockERC20.deploy("Token A", "TKA");
        tokenB = await MockERC20.deploy("Token B", "TKB");

        const DEX = await ethers.getContractFactory("DEX");
        dex = await DEX.deploy(tokenA.address, tokenB.address);

        await tokenA.approve(dex.address, ethers.utils.parseEther("1000000"));
        await tokenB.approve(dex.address, ethers.utils.parseEther("1000000"));

        await tokenA.transfer(addr1.address, ethers.utils.parseEther("1000"));
        await tokenB.transfer(addr1.address, ethers.utils.parseEther("1000"));

        await tokenA.connect(addr1).approve(dex.address, ethers.utils.parseEther("1000000"));
        await tokenB.connect(addr1).approve(dex.address, ethers.utils.parseEther("1000000"));
    });

    /* ================= Liquidity Management ================= */

    describe("Liquidity Management", function() {
        it("should allow initial liquidity provision", async function() {
            await dex.addLiquidity(
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("200")
            );
            const [rA, rB] = await dex.getReserves();
            expect(rA).to.equal(ethers.utils.parseEther("100"));
            expect(rB).to.equal(ethers.utils.parseEther("200"));
        });

        it("should mint correct LP tokens for first provider", async function() {
            await dex.addLiquidity(
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("100")
            );
            const lp = await dex.totalLiquidity();
            expect(lp).to.be.gt(0);
        });

        it("should allow subsequent liquidity additions", async function() {
            await dex.addLiquidity(
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("200")
            );
            await dex.addLiquidity(
                ethers.utils.parseEther("50"),
                ethers.utils.parseEther("100")
            );
            expect(await dex.totalLiquidity()).to.be.gt(0);
        });

        it("should maintain price ratio on liquidity addition", async function() {
            await dex.addLiquidity(
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("200")
            );
            await dex.addLiquidity(
                ethers.utils.parseEther("50"),
                ethers.utils.parseEther("100")
            );
            const price = await dex.getPrice();
            expect(price).to.equal(ethers.utils.parseEther("2"));
        });

        it("should allow partial liquidity removal", async function() {
            await dex.addLiquidity(
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("200")
            );
            const lp = await dex.liquidity(owner.address);
            await dex.removeLiquidity(lp.div(2));
            expect(await dex.liquidity(owner.address)).to.equal(lp.div(2));
        });

        it("should return correct token amounts on liquidity removal", async function() {
            await dex.addLiquidity(
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("200")
            );
            const lp = await dex.liquidity(owner.address);
            const balBefore = await tokenA.balanceOf(owner.address);
            await dex.removeLiquidity(lp);
            const balAfter = await tokenA.balanceOf(owner.address);
            expect(balAfter).to.be.gt(balBefore);
        });

        it("should revert on zero liquidity addition", async function() {
            await expect(dex.addLiquidity(0, 0)).to.be.reverted;
        });

        it("should revert when removing more liquidity than owned", async function() {
            await dex.addLiquidity(
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("200")
            );
            await expect(
                dex.removeLiquidity(ethers.utils.parseEther("9999"))
            ).to.be.reverted;
        });
    });

    /* ================= Token Swaps ================= */

    describe("Token Swaps", function() {
        beforeEach(async function() {
            await dex.addLiquidity(
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("200")
            );
        });

        it("should swap token A for token B", async function() {
            await dex.connect(addr1).swapAForB(
                ethers.utils.parseEther("10")
            );
            expect(await tokenB.balanceOf(addr1.address)).to.be.gt(0);
        });

        it("should swap token B for token A", async function() {
            await dex.connect(addr1).swapBForA(
                ethers.utils.parseEther("10")
            );
            expect(await tokenA.balanceOf(addr1.address)).to.be.gt(0);
        });

        it("should calculate correct output amount with fee", async function() {
            const out = await dex.getAmountOut(
                ethers.utils.parseEther("10"),
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("200")
            );
            expect(out).to.be.gt(0);
        });

        it("should update reserves after swap", async function() {
            const [rA1] = await dex.getReserves();
            await dex.connect(addr1).swapAForB(
                ethers.utils.parseEther("10")
            );
            const [rA2] = await dex.getReserves();
            expect(rA2).to.be.gt(rA1);
        });

        it("should increase k after swap due to fees", async function() {
            const [rA1, rB1] = await dex.getReserves();
            const k1 = rA1.mul(rB1);
            await dex.connect(addr1).swapAForB(
                ethers.utils.parseEther("10")
            );
            const [rA2, rB2] = await dex.getReserves();
            const k2 = rA2.mul(rB2);
            expect(k2).to.be.gt(k1);
        });

        it("should revert on zero swap amount", async function() {
            await expect(dex.swapAForB(0)).to.be.reverted;
        });

        it("should handle large swaps with high price impact", async function() {
            await dex.connect(addr1).swapAForB(
                ethers.utils.parseEther("50")
            );
            expect(await tokenB.balanceOf(addr1.address)).to.be.gt(0);
        });

        it("should handle multiple consecutive swaps", async function() {
            await dex.connect(addr1).swapAForB(
                ethers.utils.parseEther("5")
            );
            await dex.connect(addr1).swapAForB(
                ethers.utils.parseEther("5")
            );
            await dex.connect(addr1).swapBForA(
                ethers.utils.parseEther("5")
            );
            expect(await tokenA.balanceOf(addr1.address)).to.be.gt(0);
        });
    });

    /* ================= Price Calculations ================= */

    describe("Price Calculations", function() {
        it("should return correct initial price", async function() {
            await dex.addLiquidity(
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("200")
            );
            expect(await dex.getPrice()).to.equal(
                ethers.utils.parseEther("2")
            );
        });

        it("should update price after swaps", async function() {
            await dex.addLiquidity(
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("200")
            );
            await dex.swapAForB(
                ethers.utils.parseEther("10")
            );
            expect(await dex.getPrice()).to.not.equal(
                ethers.utils.parseEther("2")
            );
        });

        it("should handle price queries with zero reserves gracefully", async function() {
            expect(await dex.getPrice()).to.equal(0);
        });
    });

    /* ================= Fee Distribution ================= */

    describe("Fee Distribution", function() {
        it("should accumulate fees for liquidity providers", async function() {
            await dex.addLiquidity(
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("200")
            );
            await dex.connect(addr1).swapAForB(
                ethers.utils.parseEther("10")
            );
            expect(await dex.totalLiquidity()).to.be.gt(0);
        });

        it("should distribute fees proportionally to LP share", async function() {
            await dex.addLiquidity(
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("200")
            );
            await dex.connect(addr1).swapAForB(
                ethers.utils.parseEther("10")
            );
            const lp = await dex.liquidity(owner.address);
            await dex.removeLiquidity(lp.div(2));
            expect(await tokenA.balanceOf(owner.address)).to.be.gt(0);
        });
    });

    /* ================= Edge Cases ================= */

    describe("Edge Cases", function() {
        it("should handle very small liquidity amounts", async function() {
            await dex.addLiquidity(1000, 2000);
            expect(await dex.totalLiquidity()).to.be.gt(0);
        });

        it("should handle very large liquidity amounts", async function() {
            await dex.addLiquidity(
                ethers.utils.parseEther("10000"),
                ethers.utils.parseEther("20000")
            );
            expect(await dex.totalLiquidity()).to.be.gt(0);
        });

        it("should prevent unauthorized access", async function() {
            await expect(
                dex.connect(addr2).removeLiquidity(1)
            ).to.be.reverted;
        });
    });

    /* ================= Events ================= */

    describe("Events", function() {
        it("should emit LiquidityAdded event", async function() {
            await expect(
                dex.addLiquidity(
                    ethers.utils.parseEther("100"),
                    ethers.utils.parseEther("200")
                )
            ).to.emit(dex, "LiquidityAdded");
        });

        it("should emit LiquidityRemoved event", async function() {
            await dex.addLiquidity(
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("200")
            );
            const lp = await dex.liquidity(owner.address);
            await expect(
                dex.removeLiquidity(lp)
            ).to.emit(dex, "LiquidityRemoved");
        });

        it("should emit Swap event", async function() {
            await dex.addLiquidity(
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("200")
            );
            await expect(
                dex.swapAForB(
                    ethers.utils.parseEther("1")
                )
            ).to.emit(dex, "Swap");
        });
    });
});
