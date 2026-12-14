"""Render all 3315 frames (110.5s @ 30fps) via 4 parallel Chromium pages."""
import asyncio, os
from playwright.async_api import async_playwright

URL = "file:///home/ssm-user/lintel-demo-work/Lintel-src/demo-video/src/index.html"
OUT = "/home/ssm-user/lintel-demo-work/frames"
FPS = 30; DUR = 110.5; N = int(FPS * DUR)
WORKERS = 4

async def worker(browser, wid, ranges):
    page = await browser.new_page(viewport={"width": 1920, "height": 1080})
    await page.goto(URL)
    await page.wait_for_timeout(500)
    for i in ranges:
        t = i / FPS
        await page.evaluate(f"window.setTime({t:.4f})")
        await page.screenshot(path=f"{OUT}/f_{i:05d}.jpg", type="jpeg", quality=92)
    await page.close()
    print(f"worker {wid} done", flush=True)

async def main():
    os.makedirs(OUT, exist_ok=True)
    chunks = [[] for _ in range(WORKERS)]
    for i in range(N):
        chunks[i % WORKERS].append(i)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        await asyncio.gather(*[worker(browser, w, c) for w, c in enumerate(chunks)])
        await browser.close()
    print("ALL FRAMES DONE", N)

asyncio.run(main())
