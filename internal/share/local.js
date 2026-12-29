// Opened from a folder, a browser neither runs the reader nor reads the files beside the page, and the page stays empty.
// A plain script does run there, so this one says what to do instead.
if (location.protocol === 'file:') {
  const zh = /^zh/i.test(navigator.language || '')
  const words = zh
    ? {
        title: '这份分享要从网址打开',
        why: '直接双击打开时，浏览器不会去读旁边的文件。下面哪一种都行：',
        ways: [
          ['有 Weft', '在「交付」里点「打开别人给的」，选收到的压缩包。'],
          ['放到网上', '把整个文件夹传到任意一个网站，再打开它的网址。'],
          ['就在这台电脑上看', '在这个文件夹里运行下面这行，再打开 http://localhost:8000', 'python3 -m http.server 8000'],
        ],
      }
    : {
        title: 'This share opens from an address',
        why: 'Opened from a folder, a browser does not read the files beside this page. Any of these will do:',
        ways: [
          ['With Weft', 'Under Deliver, press “Open a share” and choose the archive you were sent.'],
          ['On a website', 'Upload the whole folder to any website and open its address.'],
          ['On this computer only', 'Run this line in the folder, then open http://localhost:8000', 'python3 -m http.server 8000'],
        ],
      }
  const make = (tag, className, ...inside) => {
    const node = document.createElement(tag)
    if (className) node.className = className
    node.append(...inside)
    return node
  }
  const page = document.documentElement
  page.lang = zh ? 'zh-CN' : 'en'
  page.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  const ways = words.ways.map(([name, how, line]) => make('li', '', make('b', '', name), make('span', '', how), ...(line ? [make('code', '', line)] : [])))
  document.getElementById('root').replaceChildren(make('div', 'weft-door', make('h1', '', words.title), make('p', '', words.why), make('ul', 'weft-door-ways', ...ways)))
}
