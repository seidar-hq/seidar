//! Seidar automation contracts on a mainnet fork, one test binary (one link):
//! real Blend Fixed v2.1, Reflector, XLM/USDC SACs, the Soroswap aggregator and
//! the Soroswap / Aqua pools its live routes use, the Aqua XLM/USDC pool and the
//! XOXNO controller (contracts/fork/fixtures/mainnet.json).

extern crate std;

mod common;

mod actions;
mod baseline;
mod exploits;
mod fees;
mod fourth_pass;
mod lp;
mod protect;
mod second_pass;
mod unwind;
mod xoxno;
