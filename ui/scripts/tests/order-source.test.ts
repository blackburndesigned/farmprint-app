// orders.source: Test bench orders behave like manual ones everywhere except inventory.
import { TEST_BENCH_SOURCE, isLocalOrderSource, isShopOrderSource, isTestBenchSource, orderSourceLabel } from "../../src/orderSource";
import { check, done } from "./check";

check(TEST_BENCH_SOURCE === "test_bench", "the Test bench source value matches fp-core");
check(isLocalOrderSource("manual") && isLocalOrderSource("test_bench") && isLocalOrderSource(" Test_Bench "), "manual and Test bench orders are FarmPrint's own");
check(!isShopOrderSource("test_bench"), "a Test bench order never gets the website-price treatment");
check(isShopOrderSource("website") && isShopOrderSource("") && isShopOrderSource(null), "website (and old blank rows) keep the shop's price");
check(isTestBenchSource("test_bench") && !isTestBenchSource("manual"), "Test bench is recognized");
check(orderSourceLabel("test_bench") === "manual (Test bench)" && orderSourceLabel("manual") === "manual" && orderSourceLabel("") === "website", "Source row labels");
done();
