import { expect, test } from "bun:test";
import { planBack, type FeedSnapshot } from "./feedReturn.js";

const origin = "https://ai-news.helloworldfirm.com";
const snapshot: FeedSnapshot = {
  url: "/?company=OpenAI", y: 900, anchor: "a", anchorTop: 100, visible: 40, pages: 2, view: "all", groups: [],
};

test("a reader who came from the feed goes back through history", () => {
  expect(planBack(`${origin}/?company=OpenAI`, origin, 2, snapshot))
    .toEqual({ href: "/?company=OpenAI", useHistory: true, restore: false });
});

test("a feed link opened in a new tab loads the same feed and restores it", () => {
  expect(planBack(`${origin}/?company=OpenAI`, origin, 1, snapshot))
    .toEqual({ href: "/?company=OpenAI", useHistory: false, restore: true });
});

test("after reading a second article, Back still returns to the filtered feed", () => {
  expect(planBack(`${origin}/article/abc/`, origin, 3, snapshot))
    .toEqual({ href: "/?company=OpenAI", useHistory: false, restore: true });
});

test.each(["", "https://news.example.com/item", "not a url"])("arriving from %p leads to the home feed", (referrer) => {
  expect(planBack(referrer, origin, 5, snapshot)).toEqual({ href: "/", useHistory: false, restore: false });
});
