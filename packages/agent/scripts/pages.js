'use strict'

const listings = () => {
  const cards = Array.from({ length: 80 }, (_, index) => {
    const price = 12000 + index * 137
    return `<article class="card">
      <a href="/item/${index}"><h2>BMW X3 ${2018 + (index % 8)} ${index}</h2></a>
      <p class="price">${price} €</p>
      <p>${'Leather seats, navigation, service history. '.repeat(6)}</p>
      <button type="button">Save ${index}</button>
    </article>`
  }).join('')
  return `<!doctype html><html><head><title>Listings</title></head><body>
    <form><input aria-label="Search"><button type="submit">Search</button></form>
    <main>${cards}</main></body></html>`
}

const grid = () => {
  const cells = Array.from(
    { length: 400 },
    (_, index) =>
      `<a href="/i/${index}"><span>Item ${index} bmw</span></a><button type="button">Item ${index} bmw</button>`
  ).join('')
  return `<!doctype html><html><head><title>Grid</title>
    <style>body{margin:0;font:11px/1.1 sans-serif}#grid{display:flex;flex-wrap:wrap}a,button{width:90px;height:18px}</style>
    </head><body><div id="grid">${cells}</div></body></html>`
}

const long = () => {
  const blocks = Array.from(
    { length: 2000 },
    (_, index) =>
      `<p>Paragraph ${index}. ${'The quick brown fox jumps over the lazy dog. '.repeat(
        4
      )} <a href="/p/${index}">link ${index}</a></p>`
  ).join('')
  return `<!doctype html><html><head><title>Long</title></head><body>
    <input aria-label="Search"><button>Go</button>${blocks}</body></html>`
}

module.exports = { listings: listings(), grid: grid(), long: long() }
