// Įklijuok į https://get.piksel.lt/_/  → DevTools Console (Cmd+Option+J)
(async () => {
  const updates = [
  {
    "id": "3oic7ccmk8tqand",
    "name": "Kalvarijų",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/kalvariju"
  },
  {
    "id": "4bbocc7dqwc9e4i",
    "name": "Nordika",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/nordika"
  },
  {
    "id": "tl6qpefh1ssrxus",
    "name": "Kareivių",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/kareiviu"
  },
  {
    "id": "dsv1z5klq5nthwu",
    "name": "Ozas",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/ozas"
  },
  {
    "id": "z4kvcyc17l4a3w1",
    "name": "Compensa",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/compensa"
  },
  {
    "id": "odhc206dr1lv034",
    "name": "Senukai",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/senukai"
  },
  {
    "id": "tcmax2p88xj03qx",
    "name": "Akropolis",
    "city": "Kaunas",
    "link": "https://www.piksel.lt/ekranai/kaunas-akropolis"
  },
  {
    "id": "d0jkbmhurtmccj8",
    "name": "Mega",
    "city": "Kaunas",
    "link": "https://www.piksel.lt/ekranai/mega"
  },
  {
    "id": "xo277if08fzzm13",
    "name": "Baltijos",
    "city": "Klaipėda",
    "link": "https://www.piksel.lt/ekranai/baltijos"
  },
  {
    "id": "cgh8utxq0mixy3m",
    "name": "Šilutės",
    "city": "Klaipėda",
    "link": "https://www.piksel.lt/ekranai/silutes"
  },
  {
    "id": "ofdknx7qoj2t27u",
    "name": "Rūta",
    "city": "Šiauliai",
    "link": "https://www.piksel.lt/ekranai/ruta"
  },
  {
    "id": "d9ve1athq5al5is",
    "name": "Dubijos",
    "city": "Šiauliai",
    "link": "https://www.piksel.lt/ekranai/dubijos"
  },
  {
    "id": "u4ixti0cnz15zj7",
    "name": "Alytus",
    "city": "Alytus",
    "link": "https://www.piksel.lt/ekranai/alytus"
  },
  {
    "id": "x5uni2b7yhbuxkc",
    "name": "Marijampolė",
    "city": "Marijampolė",
    "link": "https://www.piksel.lt/ekranai/marijampole"
  },
  {
    "id": "z6msjm9k2h2fxu6",
    "name": "Centras",
    "city": "Kaunas",
    "link": "https://www.piksel.lt/ekranai/kaunas-centras"
  },
  {
    "id": "g690tqd81g8j50v",
    "name": "Ukmergės",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/ukmerges"
  },
  {
    "id": "tbqfx89v3bcxo7c",
    "name": "Pašilaičiai",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/pasilaiciai"
  },
  {
    "id": "5wlrmdzgey7vxoy",
    "name": "Joniškis",
    "city": "Joniškis",
    "link": "https://www.piksel.lt/ekranai/joniskis"
  },
  {
    "id": "853f8yr79vdag2p",
    "name": "Centras",
    "city": "Panevėžys",
    "link": "https://www.piksel.lt/ekranai/panevezys-centras"
  },
  {
    "id": "u3zcf01iy9glj1l",
    "name": "Maxima",
    "city": "Panevėžys",
    "link": "https://www.piksel.lt/ekranai/maxima"
  },
  {
    "id": "05hvh041gjgipin",
    "name": "Utena",
    "city": "Utena",
    "link": "https://www.piksel.lt/ekranai/utena"
  },
  {
    "id": "rh3w0wgpatjrqmt",
    "name": "Jonava",
    "city": "Jonava",
    "link": "https://www.piksel.lt/ekranai/jonava"
  },
  {
    "id": "n7sr9hbbkr2uvao",
    "name": "Žemaitijos",
    "city": "Mažeikiai",
    "link": "https://www.piksel.lt/ekranai/mazeikiai"
  },
  {
    "id": "ckvy4m8zlne14vp",
    "name": "Tauragė",
    "city": "Tauragė",
    "link": "https://www.piksel.lt/ekranai/taurage"
  },
  {
    "id": "qj7fbnsq4528au3",
    "name": "Pilaitė",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/pilaite"
  },
  {
    "id": "5lho8d3ziq9ovk1",
    "name": "Spaudos rūmai",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/spaudos-rumai"
  },
  {
    "id": "yqbd96sxid1orra",
    "name": "Molas",
    "city": "Kaunas",
    "link": "https://www.piksel.lt/ekranai/molas"
  },
  {
    "id": "fy2jjyol2qqousk",
    "name": "Girstučio",
    "city": "Kaunas",
    "link": "https://www.piksel.lt/ekranai/girstucio"
  },
  {
    "id": "hj5ny7q0kg8ob8m",
    "name": "Pramonės",
    "city": "Kaunas",
    "link": "https://www.piksel.lt/ekranai/pramones"
  },
  {
    "id": "p8gz1sx5la3bgwl",
    "name": "Urmas",
    "city": "Kaunas",
    "link": "https://www.piksel.lt/ekranai/urmas"
  },
  {
    "id": "bltbap72zbpvctl",
    "name": "Taikos",
    "city": "Kaunas",
    "link": "https://www.piksel.lt/ekranai/taikos-pr"
  },
  {
    "id": "y389fa8ii71w02m",
    "name": "Outlet",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/outlet"
  },
  {
    "id": "10kniw3waz844s2",
    "name": "Vytauto pr.",
    "city": "Kaunas",
    "link": "https://www.piksel.lt/ekranai/vytauto-pr"
  },
  {
    "id": "6uw3r74x369w7x2",
    "name": "RYO",
    "city": "Panevėžys",
    "link": "https://www.piksel.lt/ekranai/ryo"
  },
  {
    "id": "d1j7r55xm5cp99b",
    "name": "Klaipėdos",
    "city": "Panevėžys",
    "link": "https://www.piksel.lt/ekranai/klaipedos"
  },
  {
    "id": "x5cgb8l7070xwho",
    "name": "Lazdynai",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/lazdynai"
  },
  {
    "id": "8ovh47ucsc1xz37",
    "name": "Šeškinės",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/seskines"
  },
  {
    "id": "xl6z0o5z6p7hbal",
    "name": "Pedagoginis",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/pedagoginis"
  },
  {
    "id": "371fh66b00ty0uk",
    "name": "Geležinio Vilko",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/gelezinio-vilko"
  },
  {
    "id": "774t3lv97c6v9qq",
    "name": "Narbuto",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/narbuto"
  },
  {
    "id": "yc846lvk92q4611",
    "name": "Jasinskio",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/jasinskio"
  },
  {
    "id": "2lba7l2da7r93z0",
    "name": "Konstitucijos",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/konstitucijos"
  },
  {
    "id": "262zil0965t4rh1",
    "name": "Centras",
    "city": "Klaipėda",
    "link": "https://www.piksel.lt/ekranai/klaipeda-centras"
  },
  {
    "id": "9wiob10x522h07i",
    "name": "Iš Senamiesčio",
    "city": "Kaunas",
    "link": "https://www.piksel.lt/ekranai/is-senamiescio"
  },
  {
    "id": "xta534d3j343uzo",
    "name": "Į Senamiestį",
    "city": "Kaunas",
    "link": "https://www.piksel.lt/ekranai/i-senamiesti"
  },
  {
    "id": "641rcg36nnq3i9x",
    "name": "Ateities",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/ateities"
  },
  {
    "id": "bk0z8gd52347gni",
    "name": "Žemaičių plentas",
    "city": "Kaunas",
    "link": "https://www.piksel.lt/ekranai/zemaiciu-plentas"
  },
  {
    "id": "7a3hcv0msk3v0ef",
    "name": "Vilniaus",
    "city": "Panevėžys",
    "link": "https://www.piksel.lt/ekranai/vilniaus"
  },
  {
    "id": "0n331qw8r35uiek",
    "name": "Panorama",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/panorama"
  },
  {
    "id": "6c57a5845lt0v0e",
    "name": "Narbuto žiedas",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/narbuto-ziedas"
  },
  {
    "id": "9f7vl47t3g88q52",
    "name": "Šilainių",
    "city": "Kaunas",
    "link": "https://www.piksel.lt/ekranai/silainiai"
  },
  {
    "id": "km2b43p066mhki3",
    "name": "Laisvės kelias",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/laisves-kelias"
  },
  {
    "id": "qxvlabdu18wk14p",
    "name": "Akropolis △",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/vilnius-akropolis"
  },
  {
    "id": "9e9d2oezptn5ld7",
    "name": "Mada",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/mada"
  },
  {
    "id": "59x21n5ytqz55l9",
    "name": "Justiniškės",
    "city": "Vilnius",
    "link": "https://www.piksel.lt/ekranai/justiniskes"
  },
  {
    "id": "8z1542zn3rz5604",
    "name": "Varnių",
    "city": "Kaunas",
    "link": "https://www.piksel.lt/ekranai/varniu"
  }
];
  const authRaw = localStorage.getItem('pocketbase_auth') || localStorage.getItem('_superusers_pocketbase_auth');
  let token = '';
  try { token = JSON.parse(authRaw || '{}').token || ''; } catch {}
  if (!token) {
    alert('Nerastas admin tokenas. Prisijunk prie https://get.piksel.lt/_/ ir bandyk dar kartą.');
    throw new Error('No PB admin token in localStorage');
  }
  let ok = 0, fail = 0;
  for (const u of updates) {
    const res = await fetch(`/api/collections/screens/records/${u.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: token,
      },
      body: JSON.stringify({ link: u.link }),
    });
    if (res.ok) { ok++; console.log('OK', u.name); }
    else { fail++; console.error('FAIL', u.name, await res.text()); }
  }
  console.log(`Baigta: ok=${ok} fail=${fail}`);
  alert(`Baigta: ok=${ok} fail=${fail}`);
})();
