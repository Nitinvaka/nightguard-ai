const paths={
overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
pulse:'M2 12h5l3-9 4 18 3-9h5',shield:'M12 2l9 4v6q0 6-9 10-9-4-9-10V6z M8 12l3 3 5-6',
branch:'M6 8v8 M6 16q0-5 6-5t6-4 M6 3a2.5 2.5 0 1 1-.1 0 M6 16a2.5 2.5 0 1 1-.1 0 M18 3a2.5 2.5 0 1 1-.1 0',
file:'M5 2h9l5 5v15H5z M14 2v6h5 M9 12h6 M9 16h6',arrow:'M4 12h16 M14 6l6 6-6 6',close:'M5 5l14 14 M19 5L5 19',
issue:'M12 2a10 10 0 1 1-.1 0 M12 7v6 M12 17h.01',check:'M4 12l5 5L20 6',menu:'M3 6h18 M3 12h18 M3 18h18',
search:'M10 3a7 7 0 1 1-.01 0 M15 15l6 6',code:'M7 6l-6 6 6 6 M17 6l6 6-6 6 M14 3l-4 18',
repo:'M5 19V5q0-2 2-2h12v14H7a2 2 0 0 0 0 4h12 M17 17v4 M9 7h6',
plan:'M4 5h5v5H4z M15 14h5v5h-5z M9 7h5q4 0 4 4v3 M3 15l3 3 5-6',
send:'M3 10L21 3l-7 18-3-8z M11 13L21 3',clock:'M12 2a10 10 0 1 1-.01 0 M12 6v6l4 2',
moon:'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z',review:'M4 4h16v13H9l-5 4z M8 10l3 3 5-6',chev:'M9 5l7 7-7 7',down:'M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5'
};

export function Icon({name}:{name:keyof typeof paths}){return <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>}
export function Brand(){return <div className="brand"><svg width="35" height="38" viewBox="0 0 40 42"><path fill="#ae96ff" d="M3 5L13 10Q20 7 27 10L37 5V20Q37 30 20 39Q3 30 3 20Z"/><path fill="#171329" d="M7 14Q16 13 20 20Q24 13 33 14Q33 27 20 28Q7 27 7 14"/><path fill="#ebe5ff" d="M10 17L17 20Q11 24 10 17M30 17L23 20Q29 24 30 17"/><path fill="#241f41" d="M17 29H23L20 33Z"/></svg><span>NightGuard <b>AI</b></span></div>}
