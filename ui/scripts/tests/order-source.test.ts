// orders.source: Test bench orders behave like manual ones everywhere except inventory.
import { TEST_BENCH_SOURCE, isLocalOrderSource, isShopOrderSource, isTestBenchSource, orderSourceLabel } from "../../src/orderSource";
import { isWebsiteOrder } from "../../src/orderLineThumbs";
import type { Order } from "../../src/types";
import { check, done } from "./check";

const orderWith = (source: string | null) => ({ source } as unknown as Order);

check(TEST_BENCH_SOURCE === "test_bench", "the Test bench source value matches fp-core");
check(isLocalOrderSource("manual") && isLocalOrderSource("test_bench") && isLocalOrderSource(" Test_Bench "), "manual and Test bench orders are FarmPrint's own");
check(!isShopOrderSource("test_bench"), "a Test bench order never gets the website-price treatment");
check(isShopOrderSource("website") && isShopOrderSource("") && isShopOrderSource(null), "website (and old blank rows) keep the shop's price");
check(isTestBenchSource("test_bench") && !isTestBenchSource("manual"), "Test bench is recognized");
check(orderSourceLabel("test_bench") === "manual (Test bench)" && orderSourceLabel("manual") === "manual" && orderSourceLabel("") === "website", "Source row labels");
// Background website renders must skip Test bench orders like manual ones.
check(!isWebsiteOrder(orderWith("manual")) && !isWebsiteOrder(orderWith("test_bench")), "manual and Test bench orders are not website orders");
check(isWebsiteOrder(orderWith("website")) && isWebsiteOrder(orderWith("")) && isWebsiteOrder(orderWith(null)), "shop and old blank orders are website orders");
done();
