// Each example has its own subject and staging. Style fragments are kept separate
// so changing a look never overwrites the user's prompt.
export const axes = ["光影", "色彩", "笔触", "画风", "阴影", "材质"];
const data = `向日葵逆光|光影|#f4c361 #bc7135 #4d4538|golden backlight through petals;honey yellow and muted olive;fine hair highlights;cinematic anime illustration;leaf shadows across the face;translucent fabric|花田草帽:a woman in a straw hat holding sunflowers, close portrait, one bee in the distance|山间风车:a white windmill on a green ridge, sunflowers framing the foreground, low angle|麦田单车:a cyclist following a wheat field path, scarf in the wind, distant hills
窗边午茶|光影|#ffddab #8c674e #1f3b50|angled sunlight through a tall window;champagne gold and midnight blue;precise edge highlights;ornate anime illustration;long window frame shadows;polished brass and porcelain|蓝帽茶客:a silver-haired woman in a blue hat raising a teacup, half-length portrait, an arched window|桌上来客:a sparrow perched beside a lemon tart, teapot reflected in a marble table|小提琴室:a violinist tuning her instrument beside tall curtains, quiet baroque room
霓虹雨夜|光影|#1ad4db #cb4782 #152543|neon rim light;cyan and magenta;luminous streaks;urban anime key visual;deep violet shadows;wet asphalt reflections|夜班站台:a commuter with a clear umbrella on an empty elevated platform, passing train|雨中快递:a courier beside a parked scooter, glowing shopfronts, waist level camera|窗外城市:a cat watching traffic trails from a rain-streaked apartment window
雪后蓝调|光影|#d6e8f7 #6892b4 #334264|blue hour skylight;ice blue with a warm amber accent;delicate linework;quiet winter anime;soft indigo shadows;powder snow and wool|红围巾:a dark-haired woman wrapping a red scarf, breath in cold air, snowy alley|雪地小屋:a cabin below a snowy pine forest, one amber window, fresh footprints|冬日站牌:a fox curled up underneath a countryside bus stop, falling snow
舞台聚光|光影|#fc8c5d #8e3768 #171838|a single hard spotlight;coral and dark violet;energetic strokes;live concert anime;high contrast silhouettes;brushed metal and stage haze|独唱:a singer holding a microphone with both hands, side view, drifting confetti|鼓点:a drummer at the instant before a cymbal strike, dramatic low angle|谢幕:a quartet bowing in unison, seen from behind the curtains
林间光斑|光影|#e8dba2 #87a964 #22483c|dappled light through leaves;sage green and pale gold;soft layered strokes;lyrical anime painting;broken foliage shadows;moss and bark texture|林下读信:a traveler opening a letter under a cedar tree, soft breeze, medium shot|溪流石桥:a stone arch bridge over a clear stream, ferns on both banks|露营清晨:a kettle steaming beside a small tent, morning mist, dew on grass
清透赛璐璐|动漫|#77c5ee #faf1d5 #e47464|clear daylight;fresh primary colors;clean tapered outlines;modern cel animation;two-tone shadows;flat matte fills|天台微风:a young adult with a short black bob holding a paper airplane on a rooftop, low clouds|海风列车:a red train crossing a bridge beside the sea, distant snowy peak, bright sky|杂货铺:a striped cat resting on a crate of oranges outside a corner store
怀旧动画|动漫|#ebae84 #668591 #53405c|soft halation;faded coral and teal;hand-inked contours;1990s hand-painted animation;hard cel shadows;subtle analog grain|旧唱片店:a record collector flipping through vinyl sleeves, busy shelves, afternoon|末班电车:a tired office worker asleep beside a train window, city lights beyond|海港电话亭:a blue phone booth beside an old ferry terminal, seagulls circling
白底立绘|动漫|#f7f6ed #99b1d5 #46577e|even studio light;restrained accent colors;crisp contour lines;full body character design;minimal contact shadow;matte fabrics, plain white background|星图测绘师:solo, adult cartographer, navy cape, leather satchel, holding a folded star chart, standing, feet visible|邮差:solo, bicycle messenger, cropped yellow jacket, loose trousers, canvas mailbag, relaxed stance|钟表匠:solo, clockmaker with round glasses, rolled sleeves and apron, holding a pocket watch
柔彩插画|动漫|#f4c9d4 #ebdebe #a7c4dc|diffuse window light;powder pink and periwinkle;thin colored lines;pastel anime illustration;blended soft shadows;soft woven cloth|编发少女:a woman tying a ribbon in her braid, small mirror, pastel room|花店柜台:a florist sorting sweet peas into glass jars, close view of hands|甜品角落:a rabbit curled up beside a strawberry cake and a folded napkin
机甲设定|动漫|#d3d9db #446a79 #e37832|cool directional light;steel gray and signal orange;technical linework;science fiction concept art;sharp occlusion shadows;ceramic armor plates|机库检修:a maintenance robot suspended in a hangar, exposed cables and numbered bays|远征载具:a six-wheeled exploration rover on a rocky plain, side profile|云端港口:a passenger airship docking at a floating port, tiny workers on a catwalk
黑白漫画|动漫|#f8f6ed #999993 #23232a|hard side light;monochrome;confident ink outlines;manga panel;bold black shadows;halftone screentones|错过列车:a traveler sprinting with a suitcase as train doors close, diagonal composition|棋局:a chess player considering a move, close-up on eyes, chess pieces in foreground|天台鸽群:a flock of pigeons taking flight from a water tower, sweeping perspective
透明水彩|绘材|#e4ccb4 #99b2ae #648b9e|soft overcast light;watery blue and ochre;loose wet-on-wet washes;transparent watercolor;soft bleeding shadows;cold-pressed paper|渡船:a little wooden ferry near a stone jetty, reeds bending in the wind|山街:a winding hillside street with blue shutters, flower pots and laundry|玻璃花瓶:a clear vase with three poppies on linen, petals scattered nearby
厚涂油画|绘材|#e3af73 #9c5040 #345553|warm directional light;burnt sienna and teal;visible impasto strokes;expressive oil painting;rich shadow masses;thick pigment on canvas|灯塔风暴:a lighthouse in heavy seas, waves breaking against a cliff|陶艺师:a potter shaping clay on a wheel, concentrated gaze, studio shelves|乡间黄昏:a winding dirt trail between cypress trees, sun setting behind a farmhouse
铅笔速写|绘材|#f4e8d4 #928878 #43403c|gentle top light;warm graphite gray;crosshatching and loose contours;observational pencil sketch;hatched shadows;toothy cream paper|咖啡店侧影:a barista in profile preparing pour-over coffee, kettle held high|老相机:an old folding camera with a worn leather strap, three-quarter view|午睡:a curled sleeping dog on a rumpled blanket, paws tucked underneath
东方水墨|绘材|#e9e4d3 #828e85 #2e403c|mist diffused light;ink black and pale jade;dry brush and bleeding ink;ink wash landscape;layered misty shadows;absorbent rice paper|孤舟:a fisherman in a narrow boat under a single pine branch, vast empty river|远山塔影:a distant pagoda rising through clouds above layered mountains|鹭与莲:a white egret stepping between lotus leaves, expanding ripples
木版套色|绘材|#f0dcac #477d96 #b54d34|flat ambient illumination;indigo and vermilion;carved contour lines;woodblock print;flat shadow shapes;visible wood grain|桥上行人:travelers crossing a high arched bridge beneath slanting rain|海上风帆:three fishing boats passing a headland, stylized rolling waves|夜樱小路:lanterns strung between flowering cherry trees along a curving path
彩铅绘本|绘材|#ecca87 #9dac70 #b46753|gentle morning light;warm muted colors;layered colored pencil marks;storybook illustration;soft rubbed shadows;grainy paper fibers|松鼠邮局:a squirrel sorting tiny letters inside a hollow oak, acorn shelves|路边小摊:a hedgehog selling pears from a handcart, fallen leaves|树屋夜读:a raccoon reading under a quilt in a little tree house, moon outside
浮空幻想|场景|#d1e8f4 #73b1ba #eab974|glowing cloud light;cerulean and pale gold;fine architectural detailing;fantasy matte painting;soft aerial shadows;weathered stone and mist|云海城:a city built on floating islands, narrow bridges and waterfalls, aerial view|鲸与帆船:a giant sky whale passing beneath a tiny sailboat, soaring clouds|空中花园:hanging gardens surrounding a tall observatory above a cloud layer
日系街景|场景|#95cce3 #dfad77 #50716a|afternoon sunshine;warm concrete and sky blue;carefully drawn perspective;painted anime background;long building shadows;faded wooden storefronts|铁路道口:a quiet coastal railway crossing, striped gate, power lines, ocean beyond|坡道便利店:a small convenience store on a steep street, bicycle by a vending machine|巷口面馆:a neighborhood noodle shop opening for lunch, steam escaping through curtains
电影宽银幕|场景|#e4ba83 #56787d #2d3540|low directional sunlight;muted gold and petrol blue;restrained fine detail;cinematic wide shot;long cast shadows;fine photographic grain|荒野公路:a lone van on a desert highway, low horizon, storm front in the distance|夜航:a passenger watching an airport runway through tall glass, distant headlights|废墟花园:a traveler entering an abandoned glasshouse, vines covering a grand staircase
像素街机|场景|#70409d #42c9b2 #ffb780|pixel glow;limited violet and mint palette;crisp stepped edges;16-bit pixel art;clustered shadows;ordered dithering|夜市摊位:a tiny noodle stand beneath neon lanterns, stools and a steaming pot, side view|海岛小屋:a red-roof cottage on a tiny island, palm trees, small rowboat, isometric view|山洞车站:a mine cart at an underground crystal station, hanging lamps
剪纸叠景|场景|#f0d991 #ce7051 #256c72|soft backlighting;terracotta and turquoise;precise cut edges;layered paper diorama;thin offset shadows;matte cardstock|沙漠驼队:a camel caravan following the edge of rolling dunes, round sun|深海:a sea turtle passing through overlapping coral arches, schools of fish|森林剧场:a deer framed by layers of pine trees beneath a crescent moon
玻璃梦境|场景|#aae5e7 #c3b3e6 #718cbd|prismatic caustics;aqua and lavender;delicate luminous edges;surreal illustration;soft refracted shadows;iridescent translucent glass|水晶温室:a greenhouse of crystal flowers under a curved glass dome, rain beyond|星海鲸鱼:a transparent whale swimming across a field of stars, wide still composition|玻璃花伞:a traveler holding a clear flower-shaped umbrella over a mirror lake`;
export const styles = data.split("\n").map((line, id) => {
  const [name, group, colors, parts, ...cases] = line.split("|");
  const examples = cases.map((c) => {
    const [label, subject] = c.split(":");
    return { label, subject };
  });
  return {
    id,
    name,
    group,
    colors: colors.split(" "),
    parts: parts.split(";"),
    examples,
  };
});
export function compose(
  draft: string,
  id: number,
  lightOnly: boolean,
  krea: boolean,
) {
  const s = styles[id];
  if (!s) return draft.trim();
  const f = lightOnly ? [s.parts[0], s.parts[4]] : s.parts;
  const head = draft.trim().replace(/[,，.。\s]+$/, "");
  if (!head) return "";
  return krea
    ? head + ". Render the scene with " + f.join(", ") + "."
    : [...new Set([head, ...f])].join(", ");
}
