import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome"); pg = await b.new_page(viewport={"width":1280,"height":900})
        errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:8765/"); await pg.screenshot(path="screenshot_entry.png")
        await pg.click("text=Find the right options"); await pg.wait_for_selector(".chip >> text=Standard 60 cm niche", timeout=30000)
        await pg.screenshot(path="screenshot_question.png", full_page=True)
        await pg.click(".chip >> text=Standard 60 cm niche"); await pg.wait_for_selector(".card", timeout=30000)
        await pg.wait_for_timeout(800); await pg.screenshot(path="screenshot.png", full_page=True)
        await pg.click("text=Compare these"); await pg.wait_for_timeout(500); await pg.screenshot(path="screenshot_compare.png")
        await pg.click("#mbox >> text=Close"); await pg.click(".card >> text=See offers >> nth=0"); await pg.wait_for_timeout(800); await pg.screenshot(path="screenshot_offers.png")
        await pg.click("#mbox >> text=Close")
        await pg.click("nav >> text=Evaluation T01–T10"); await pg.click("text=Run evaluation"); await pg.wait_for_selector("#evalout h3", timeout=90000); await pg.screenshot(path="screenshot_eval.png", full_page=True)
        await pg.click("nav >> text=Analytics"); await pg.wait_for_timeout(1000); await pg.screenshot(path="screenshot_kpi.png", full_page=True)
        print("errors:", errs); await b.close()
asyncio.run(main())
