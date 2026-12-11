import worker from "./worker.js";
const env = { ARABIC_API_KEY: "test-key" };
const call = async (path, body, headers = { "x-api-key": "test-key" }) => {
  const req = new Request("https://x.dev" + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const r = await worker.fetch(req, env);
  return { status: r.status, body: await r.json() };
};
const show = (label, r, keys) => {
  const b = r.body;
  const pick = keys ? Object.fromEntries(keys.map(k => [k, b[k]])) : b;
  console.log(label, r.status, JSON.stringify(pick));
};
show("health", await call("/health"));
show("noauth", await call("/normalize", { text: "x" }, {}));
show("normalize", await call("/normalize", { text: "  إِنَّ الْكِتَابَ  جَمِيلٌ ، سِعْرُهُ ١٥٠ ج.م  " }), ["text", "counts"]);
show("dialect-eg", await call("/dialect", { text: "أنا عايز أعرف إيه اللي حصل دلوقتي عشان مش فاهم حاجة" }), ["dialect", "confidence", "scores"]);
show("dialect-gulf", await call("/dialect", { text: "شلونك يبه شنو تبي الحين ماكو مشكلة" }), ["dialect", "confidence", "scores"]);
show("dialect-msa", await call("/dialect", { text: "لم يتم إصدار القرار بعد، حيث أن الوزارة تدرس الطلب" }), ["dialect", "confidence", "scores"]);
show("tashkeel", await call("/tashkeel", { text: "هذا كتاب جديد عن اللغة العربية في مصر" }), ["text", "coverage", "words_diacritized", "words_total"]);
show("analyze", await call("/analyze", { text: "عايز تقرير جديد عن السوق" }), ["normalized", "dialect"]);
show("empty", await call("/tashkeel", { text: "   " }));
show("404", await call("/nope", { text: "x" }));
const long = "ا".repeat(5001);
show("413", await call("/tashkeel", { text: long }), ["error", "max_chars"]);
