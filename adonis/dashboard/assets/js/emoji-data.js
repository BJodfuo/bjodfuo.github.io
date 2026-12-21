// ============================================================
// STANDARD (UNICODE) EMOJIS for the dashboard emoji picker
// ============================================================
// Discord's default emojis are plain Unicode: Adonis can send and react
// with them anywhere, no permission needed. One line per emoji:
// "<emoji> <search words>". Kept local because the CSP allows no CDNs.
// ============================================================

const RAW = {
    people: `😀 grinning smile happy
😃 smiley happy
😄 smile happy
😁 grin
😆 laughing satisfied
😅 sweat smile
🤣 rofl rolling laughing
😂 joy tears laughing lol
🙂 slight smile
🙃 upside down
🫠 melting
😉 wink
😊 blush
😇 innocent halo angel
🥰 smiling hearts love
😍 heart eyes love
🤩 star struck
😘 kissing heart
😗 kissing
☺️ relaxed
😚 kissing closed eyes
😙 kissing smiling eyes
🥲 smiling tear
😋 yum delicious
😛 tongue
😜 wink tongue
🤪 zany crazy
😝 squint tongue
🤑 money mouth
🤗 hug hugging
🤭 hand over mouth giggle
🫢 open eyes hand over mouth
🫣 peeking
🤫 shush quiet
🤔 thinking hmm
🫡 salute
🤐 zipper mouth
🤨 raised eyebrow sus
😐 neutral
😑 expressionless
😶 no mouth
🫥 dotted line face
😶‍🌫️ face in clouds
😏 smirk
😒 unamused
🙄 eye roll
😬 grimace
😮‍💨 exhale
🤥 lying pinocchio
🫨 shaking
😌 relieved
😔 pensive
😪 sleepy
🤤 drool
😴 sleeping zzz
😷 mask sick
🤒 thermometer sick
🤕 head bandage hurt
🤢 nauseated
🤮 vomit
🤧 sneeze
🥵 hot
🥶 cold freezing
🥴 woozy
😵 dizzy
😵‍💫 spiral eyes
🤯 mind blown exploding head
🤠 cowboy
🥳 party partying
🥸 disguise
😎 sunglasses cool
🤓 nerd
🧐 monocle
😕 confused
🫤 diagonal mouth
😟 worried
🙁 slight frown
☹️ frown
😮 open mouth wow
😯 hushed
😲 astonished
😳 flushed
🥺 pleading puppy eyes
🥹 holding back tears
😦 frowning open mouth
😧 anguished
😨 fearful
😰 anxious sweat
😥 sad relieved
😢 cry
😭 sob crying
😱 scream
😖 confounded
😣 persevere
😞 disappointed
😓 sweat
😩 weary
😫 tired
🥱 yawn
😤 triumph huff
😡 rage pouting angry
😠 angry
🤬 cursing swearing
😈 smiling imp devil
👿 imp angry devil
💀 skull dead
☠️ skull crossbones
💩 poop
🤡 clown
👹 ogre
👺 goblin
👻 ghost
👽 alien
👾 space invader
🤖 robot
😺 smiley cat
😸 smile cat
😹 joy cat
😻 heart eyes cat
😼 smirk cat
😽 kissing cat
🙀 scream cat
😿 crying cat
😾 pouting cat
🙈 see no evil monkey
🙉 hear no evil monkey
🙊 speak no evil monkey
💋 kiss lips
💌 love letter
💘 cupid heart arrow
💝 gift heart
💖 sparkling heart
💗 growing heart
💓 heartbeat
💞 revolving hearts
💕 two hearts
💟 heart decoration
❣️ heart exclamation
💔 broken heart
❤️‍🔥 heart on fire
❤️‍🩹 mending heart
❤️ red heart love
🩷 pink heart
🧡 orange heart
💛 yellow heart
💚 green heart
💙 blue heart
🩵 light blue heart
💜 purple heart
🤎 brown heart
🖤 black heart
🩶 grey heart
🤍 white heart
💯 hundred 100
💢 anger
💥 boom collision
💫 dizzy star
💦 sweat drops
💨 dash wind
🕳️ hole
💬 speech bubble
👁️‍🗨️ eye speech bubble
🗨️ left speech bubble
🗯️ anger bubble
💭 thought bubble
💤 zzz sleep
👋 wave hello bye
🤚 raised back of hand
🖐️ hand fingers splayed
✋ raised hand high five
🖖 vulcan
🫱 rightwards hand
🫲 leftwards hand
🫳 palm down
🫴 palm up
👌 ok hand
🤌 pinched fingers
🤏 pinching
✌️ victory peace
🤞 crossed fingers luck
🫰 hand index thumb crossed
🤟 love you gesture
🤘 rock on horns metal
🤙 call me shaka
👈 point left
👉 point right
👆 point up
🖕 middle finger
👇 point down
☝️ index up
🫵 point at you
👍 thumbs up yes like +1
👎 thumbs down no dislike -1
✊ raised fist
👊 punch fist bump
🤛 left fist
🤜 right fist
👏 clap
🙌 raised hands hooray
🫶 heart hands
👐 open hands
🤲 palms up
🤝 handshake deal
🙏 pray please thanks
✍️ writing hand
💅 nail polish
🤳 selfie
💪 muscle flex strong
🦾 mechanical arm
🦵 leg
🦶 foot
👂 ear
👃 nose
🧠 brain
🫀 heart organ
🫁 lungs
🦷 tooth
🦴 bone
👀 eyes look
👁️ eye
👅 tongue
👄 mouth
🫦 biting lip
👶 baby
🧒 child
👦 boy
👧 girl
🧑 person
👱 blond person
👨 man
🧔 bearded person
👩 woman
🧓 older person
👴 old man
👵 old woman
🙍 frowning person
🙎 pouting person
🙅 no gesture
🙆 ok gesture
💁 tipping hand
🙋 raising hand
🧏 deaf person
🙇 bow
🤦 facepalm
🤷 shrug
🧑‍⚕️ health worker doctor
🧑‍🎓 student
🧑‍🏫 teacher
🧑‍⚖️ judge
🧑‍🌾 farmer
🧑‍🍳 cook chef
🧑‍🔧 mechanic
🧑‍🏭 factory worker
🧑‍💼 office worker
🧑‍🔬 scientist
🧑‍💻 technologist coder
🧑‍🎤 singer
🧑‍🎨 artist
🧑‍✈️ pilot
🧑‍🚀 astronaut
🧑‍🚒 firefighter
👮 police officer
🕵️ detective
💂 guard
🥷 ninja
👷 construction worker
🫅 royalty
🤴 prince
👸 princess
👳 turban
👲 cap
🧕 headscarf
🤵 tuxedo
👰 veil bride
🤰 pregnant
🤱 breastfeeding
👼 baby angel
🎅 santa
🤶 mrs claus
🦸 superhero
🦹 supervillain
🧙 mage wizard
🧚 fairy
🧛 vampire
🧜 merperson
🧝 elf
🧞 genie
🧟 zombie
🧌 troll
💆 massage
💇 haircut
🚶 walking
🧍 standing
🧎 kneeling
🏃 running
💃 dancer
🕺 dancing man
🕴️ levitating suit
👯 bunny ears party
🧖 sauna
🧗 climbing
🤺 fencing
🏇 horse racing
⛷️ skier
🏂 snowboarder
🏌️ golf
🏄 surfing
🚣 rowing
🏊 swimming
⛹️ bouncing ball
🏋️ weight lifting gym
🚴 biking
🚵 mountain biking
🤸 cartwheel
🤼 wrestling
🤽 water polo
🤾 handball
🤹 juggling
🧘 lotus yoga
🛀 bath
🛌 in bed
👭 women holding hands
👫 couple holding hands
👬 men holding hands
💏 kiss couple
💑 couple heart
👪 family
🗣️ speaking head
👤 bust silhouette
👥 busts silhouette
🫂 people hugging
👣 footprints`,
    nature: `🐵 monkey face
🐒 monkey
🦍 gorilla
🦧 orangutan
🐶 dog face puppy
🐕 dog
🦮 guide dog
🐩 poodle
🐺 wolf
🦊 fox
🦝 raccoon
🐱 cat face
🐈 cat
🐈‍⬛ black cat
🦁 lion
🐯 tiger face
🐅 tiger
🐆 leopard
🐴 horse face
🫎 moose
🫏 donkey
🐎 horse
🦄 unicorn
🦓 zebra
🦌 deer
🦬 bison
🐮 cow face
🐂 ox
🐃 water buffalo
🐄 cow
🐷 pig face
🐖 pig
🐗 boar
🐽 pig nose
🐏 ram
🐑 sheep
🐐 goat
🐪 camel
🐫 two hump camel
🦙 llama
🦒 giraffe
🐘 elephant
🦣 mammoth
🦏 rhino
🦛 hippo
🐭 mouse face
🐁 mouse
🐀 rat
🐹 hamster
🐰 rabbit face bunny
🐇 rabbit
🐿️ chipmunk
🦫 beaver
🦔 hedgehog
🦇 bat
🐻 bear
🐻‍❄️ polar bear
🐨 koala
🐼 panda
🦥 sloth
🦦 otter
🦨 skunk
🦘 kangaroo
🦡 badger
🐾 paw prints
🦃 turkey
🐔 chicken
🐓 rooster
🐣 hatching chick
🐤 baby chick
🐥 front chick
🐦 bird
🐧 penguin
🕊️ dove peace
🦅 eagle
🦆 duck
🦢 swan
🦉 owl
🦤 dodo
🪶 feather
🦩 flamingo
🦚 peacock
🦜 parrot
🪽 wing
🐦‍⬛ black bird crow
🪿 goose
🐸 frog
🐊 crocodile
🐢 turtle
🦎 lizard
🐍 snake
🐲 dragon face
🐉 dragon
🦕 sauropod dinosaur
🦖 t-rex dinosaur
🐳 spouting whale
🐋 whale
🐬 dolphin
🦭 seal
🐟 fish
🐠 tropical fish
🐡 blowfish
🦈 shark
🐙 octopus
🐚 shell
🪸 coral
🪼 jellyfish
🐌 snail
🦋 butterfly
🐛 bug
🐜 ant
🐝 bee honeybee
🪲 beetle
🐞 lady beetle ladybug
🦗 cricket
🪳 cockroach
🕷️ spider
🕸️ spider web
🦂 scorpion
🦟 mosquito
🪰 fly
🪱 worm
🦠 microbe
💐 bouquet
🌸 cherry blossom
💮 white flower
🪷 lotus
🏵️ rosette
🌹 rose
🥀 wilted flower
🌺 hibiscus
🌻 sunflower
🌼 blossom
🌷 tulip
🪻 hyacinth
🌱 seedling
🪴 potted plant
🌲 evergreen tree
🌳 deciduous tree
🌴 palm tree
🌵 cactus
🌾 rice sheaf
🌿 herb
☘️ shamrock
🍀 four leaf clover luck
🍁 maple leaf
🍂 fallen leaf
🍃 leaves
🪹 empty nest
🪺 nest eggs
🍄 mushroom
🌍 earth africa globe
🌎 earth americas
🌏 earth asia
🌑 new moon
🌒 waxing crescent
🌓 first quarter moon
🌔 waxing gibbous
🌕 full moon
🌖 waning gibbous
🌗 last quarter moon
🌘 waning crescent
🌙 crescent moon
🌚 new moon face
🌛 first quarter moon face
🌜 last quarter moon face
🌡️ thermometer
☀️ sun
🌝 full moon face
🌞 sun face
🪐 ringed planet saturn
⭐ star
🌟 glowing star
🌠 shooting star
🌌 milky way
☁️ cloud
⛅ sun behind cloud
⛈️ thunder storm
🌤️ sun small cloud
🌥️ sun big cloud
🌦️ sun rain
🌧️ rain cloud
🌨️ snow cloud
🌩️ lightning cloud
🌪️ tornado
🌫️ fog
🌬️ wind face
🌀 cyclone
🌈 rainbow
🌂 closed umbrella
☂️ umbrella
☔ umbrella rain
⛱️ beach umbrella
⚡ zap lightning high voltage
❄️ snowflake
☃️ snowman snow
⛄ snowman
☄️ comet
🔥 fire lit hot
💧 droplet
🌊 wave ocean`,
    food: `🍇 grapes
🍈 melon
🍉 watermelon
🍊 tangerine orange
🍋 lemon
🍋‍🟩 lime
🍌 banana
🍍 pineapple
🥭 mango
🍎 red apple
🍏 green apple
🍐 pear
🍑 peach
🍒 cherries
🍓 strawberry
🫐 blueberries
🥝 kiwi
🍅 tomato
🫒 olive
🥥 coconut
🥑 avocado
🍆 eggplant
🥔 potato
🥕 carrot
🌽 corn
🌶️ hot pepper chili
🫑 bell pepper
🥒 cucumber
🥬 leafy green
🥦 broccoli
🧄 garlic
🧅 onion
🥜 peanuts
🫘 beans
🌰 chestnut
🫚 ginger
🫛 pea pod
🍞 bread
🥐 croissant
🥖 baguette
🫓 flatbread
🥨 pretzel
🥯 bagel
🥞 pancakes
🧇 waffle
🧀 cheese
🍖 meat bone
🍗 poultry leg chicken
🥩 steak
🥓 bacon
🍔 hamburger burger
🍟 fries
🍕 pizza
🌭 hot dog
🥪 sandwich
🌮 taco
🌯 burrito
🫔 tamale
🥙 stuffed flatbread
🧆 falafel
🥚 egg
🍳 cooking fried egg
🥘 paella pan
🍲 pot of food stew
🫕 fondue
🥣 bowl spoon cereal
🥗 salad
🍿 popcorn
🧈 butter
🧂 salt
🥫 canned food
🍱 bento
🍘 rice cracker
🍙 rice ball
🍚 rice
🍛 curry
🍜 ramen noodles
🍝 spaghetti pasta
🍠 sweet potato
🍢 oden
🍣 sushi
🍤 fried shrimp
🍥 fish cake
🥮 moon cake
🍡 dango
🥟 dumpling
🥠 fortune cookie
🥡 takeout box
🦀 crab
🦞 lobster
🦐 shrimp
🦑 squid
🦪 oyster
🍦 soft ice cream
🍧 shaved ice
🍨 ice cream
🍩 doughnut donut
🍪 cookie
🎂 birthday cake
🍰 shortcake
🧁 cupcake
🥧 pie
🍫 chocolate
🍬 candy
🍭 lollipop
🍮 custard pudding
🍯 honey
🍼 baby bottle
🥛 milk
☕ coffee hot beverage
🫖 teapot
🍵 tea
🍶 sake
🍾 champagne bottle
🍷 wine
🍸 cocktail
🍹 tropical drink
🍺 beer
🍻 beers cheers
🥂 clinking glasses toast
🥃 tumbler whiskey
🫗 pouring liquid
🥤 cup straw soda
🧋 bubble tea boba
🧃 juice box
🧉 mate
🧊 ice cube
🥢 chopsticks
🍽️ plate fork knife
🍴 fork knife
🥄 spoon
🔪 knife
🫙 jar
🏺 amphora`,
    activities: `🎃 jack o lantern pumpkin halloween
🎄 christmas tree
🎆 fireworks
🎇 sparkler
🧨 firecracker
✨ sparkles
🎈 balloon
🎉 tada party popper
🎊 confetti ball
🎋 tanabata tree
🎍 pine decoration
🎎 dolls
🎏 carp streamer
🎐 wind chime
🎑 moon ceremony
🧧 red envelope
🎀 ribbon
🎁 gift present
🎗️ reminder ribbon
🎟️ admission tickets
🎫 ticket
🎖️ military medal
🏆 trophy win
🏅 sports medal
🥇 first place gold
🥈 second place silver
🥉 third place bronze
⚽ soccer football
⚾ baseball
🥎 softball
🏀 basketball
🏐 volleyball
🏈 american football
🏉 rugby
🎾 tennis
🥏 frisbee
🎳 bowling
🏏 cricket game
🏑 field hockey
🏒 ice hockey
🥍 lacrosse
🏓 ping pong
🏸 badminton
🥊 boxing glove
🥋 martial arts
🥅 goal net
⛳ golf flag
⛸️ ice skate
🎣 fishing
🤿 diving mask
🎽 running shirt
🎿 skis
🛷 sled
🥌 curling stone
🎯 bullseye dart target
🪀 yo-yo
🪁 kite
🔫 water pistol
🎱 8ball billiards
🔮 crystal ball
🪄 magic wand
🎮 video game controller
🕹️ joystick
🎰 slot machine
🎲 game die dice
🧩 puzzle piece
🧸 teddy bear
🪅 pinata
🪩 mirror ball disco
🪆 nesting dolls
♠️ spades
♥️ hearts
♦️ diamonds
♣️ clubs
♟️ chess pawn
🃏 joker
🀄 mahjong
🎴 flower playing cards
🎭 performing arts theater
🖼️ framed picture
🎨 art palette
🧵 thread
🪡 sewing needle
🧶 yarn
🪢 knot
🎤 microphone karaoke
🎧 headphones
🎼 musical score
🎵 musical note
🎶 notes music
🎷 saxophone
🪗 accordion
🎸 guitar
🎹 piano keyboard
🎺 trumpet
🎻 violin
🪕 banjo
🥁 drum
🪘 long drum
🪇 maracas
🪈 flute
🎬 clapper movie
🏹 bow and arrow`,
    travel: `🚗 car red
🚕 taxi
🚙 suv
🚌 bus
🚎 trolleybus
🏎️ racing car
🚓 police car
🚑 ambulance
🚒 fire engine
🚐 minibus
🛻 pickup truck
🚚 delivery truck
🚛 articulated lorry
🚜 tractor
🛵 scooter
🏍️ motorcycle
🚲 bicycle bike
🛴 kick scooter
🛹 skateboard
🛼 roller skate
🚏 bus stop
🛣️ motorway
🛤️ railway track
⛽ fuel pump
🛞 wheel
🚨 police light siren
🚥 traffic light
🚦 vertical traffic light
🛑 stop sign
🚧 construction
⚓ anchor
🛟 ring buoy
⛵ sailboat
🛶 canoe
🚤 speedboat
🛳️ passenger ship
⛴️ ferry
🛥️ motor boat
🚢 ship
✈️ airplane
🛩️ small airplane
🛫 departure
🛬 arrival
🪂 parachute
💺 seat
🚁 helicopter
🚟 suspension railway
🚠 mountain cableway
🚡 aerial tramway
🛰️ satellite
🚀 rocket launch
🛸 flying saucer ufo
🚂 locomotive train
🚆 train
🚇 metro
🚊 tram
🚉 station
🏠 house home
🏡 house garden
🏘️ houses
🏚️ derelict house
🏗️ building construction
🏭 factory
🏢 office building
🏬 department store
🏣 post office
🏤 european post office
🏥 hospital
🏦 bank
🏨 hotel
🏪 convenience store
🏫 school
🏩 love hotel
💒 wedding
🏛️ classical building
⛪ church
🕌 mosque
🛕 hindu temple
🕍 synagogue
⛩️ shinto shrine
🕋 kaaba
⛲ fountain
⛺ tent camping
🌁 foggy
🌃 night stars
🏙️ cityscape
🌄 sunrise mountains
🌅 sunrise
🌆 city dusk
🌇 sunset
🌉 bridge night
♨️ hot springs
🎠 carousel horse
🛝 playground slide
🎡 ferris wheel
🎢 roller coaster
💈 barber pole
🎪 circus tent
🗺️ world map
🗾 map of japan
🧭 compass
🏔️ snow mountain
⛰️ mountain
🌋 volcano
🗻 mount fuji
🏕️ camping
🏖️ beach umbrella
🏜️ desert
🏝️ desert island
🏞️ national park
🏟️ stadium
🗽 statue of liberty
🗼 tokyo tower
🏰 castle
🏯 japanese castle
🗿 moai stone face
⌛ hourglass
⏳ hourglass flowing
⌚ watch
⏰ alarm clock
⏱️ stopwatch
⏲️ timer clock
🕰️ mantelpiece clock
🌐 globe meridians`,
    objects: `👓 glasses
🕶️ sunglasses
🥽 goggles
🥼 lab coat
🦺 safety vest
👔 necktie
👕 t-shirt
👖 jeans
🧣 scarf
🧤 gloves
🧥 coat
🧦 socks
👗 dress
👘 kimono
🥻 sari
🩱 swimsuit
🩲 briefs
🩳 shorts
👙 bikini
👚 blouse
🪭 folding fan
👛 purse
👜 handbag
👝 pouch
🛍️ shopping bags
🎒 backpack
🩴 thong sandal
👞 shoe
👟 sneaker running shoe
🥾 hiking boot
🥿 flat shoe
👠 high heel
👡 sandal
🩰 ballet shoes
👢 boot
👑 crown king queen
👒 hat
🎩 top hat
🎓 graduation cap
🧢 billed cap
🪖 military helmet
⛑️ rescue helmet
📿 prayer beads
💄 lipstick
💍 ring
💎 gem diamond
🔇 mute
🔈 speaker low
🔉 speaker medium
🔊 speaker loud
📢 loudspeaker
📣 megaphone
📯 postal horn
🔔 bell
🔕 no bell
📻 radio
📱 mobile phone
📲 phone arrow
☎️ telephone
📞 telephone receiver
📟 pager
📠 fax
🔋 battery
🪫 low battery
🔌 plug
💻 laptop
🖥️ desktop computer
🖨️ printer
⌨️ keyboard
🖱️ mouse computer
🖲️ trackball
💽 minidisc
💾 floppy disk save
💿 cd
📀 dvd
🧮 abacus
🎥 movie camera
🎞️ film frames
📽️ projector
📺 television tv
📷 camera
📸 camera flash
📹 video camera
📼 videocassette
🔍 magnifying glass search
🔎 magnifying glass right
🕯️ candle
💡 light bulb idea
🔦 flashlight
🏮 lantern
🪔 diya lamp
📔 notebook decorative
📕 closed book
📖 open book
📗 green book
📘 blue book
📙 orange book
📚 books
📓 notebook
📒 ledger
📃 page curl
📜 scroll
📄 page
📰 newspaper
🗞️ rolled newspaper
📑 bookmark tabs
🔖 bookmark
🏷️ label tag
💰 money bag
🪙 coin
💴 yen
💵 dollar
💶 euro
💷 pound
💸 money wings
💳 credit card
🧾 receipt
💹 chart yen
✉️ envelope
📧 email
📨 incoming envelope
📩 envelope arrow
📤 outbox
📥 inbox
📦 package box
📫 mailbox
📮 postbox
🗳️ ballot box vote
✏️ pencil
✒️ black nib
🖋️ fountain pen
🖊️ pen
🖌️ paintbrush
🖍️ crayon
📝 memo note
💼 briefcase
📁 file folder
📂 open folder
🗂️ card index dividers
📅 calendar
📆 tear off calendar
🗒️ spiral notepad
🗓️ spiral calendar
📇 card index
📈 chart increasing up
📉 chart decreasing down
📊 bar chart poll
📋 clipboard
📌 pushpin pin
📍 round pushpin
📎 paperclip
🖇️ linked paperclips
📏 ruler
📐 triangular ruler
✂️ scissors
🗃️ card file box
🗄️ file cabinet
🗑️ wastebasket trash
🔒 locked
🔓 unlocked
🔏 locked pen
🔐 locked key
🔑 key
🗝️ old key
🔨 hammer
🪓 axe
⛏️ pick
⚒️ hammer pick
🛠️ hammer wrench tools
🗡️ dagger
⚔️ crossed swords
💣 bomb
🪃 boomerang
🛡️ shield
🪚 saw
🔧 wrench
🪛 screwdriver
🔩 nut bolt
⚙️ gear settings
🗜️ clamp
⚖️ balance scale justice
🦯 white cane
🔗 link
⛓️ chains
🪝 hook
🧰 toolbox
🧲 magnet
🪜 ladder
⚗️ alembic
🧪 test tube
🧫 petri dish
🧬 dna
🔬 microscope
🔭 telescope
📡 satellite antenna
💉 syringe
🩸 blood drop
💊 pill
🩹 bandage
🩼 crutch
🩺 stethoscope
🩻 x-ray
🚪 door
🛗 elevator
🪞 mirror
🪟 window
🛏️ bed
🛋️ couch lamp
🪑 chair
🚽 toilet
🪠 plunger
🚿 shower
🛁 bathtub
🪤 mouse trap
🪒 razor
🧴 lotion bottle
🧷 safety pin
🧹 broom
🧺 basket
🧻 toilet paper roll
🪣 bucket
🧼 soap
🫧 bubbles
🪥 toothbrush
🧽 sponge
🧯 fire extinguisher
🛒 shopping cart
🚬 cigarette
⚰️ coffin
🪦 headstone
⚱️ urn
🧿 nazar amulet
🪬 hamsa
🪧 placard sign
🪪 identification card`,
    symbols: `🏧 atm
🚮 litter bin
🚰 potable water
♿ wheelchair
🚹 mens room
🚺 womens room
🚻 restroom
🚼 baby symbol
🚾 water closet wc
⚠️ warning
🚸 children crossing
⛔ no entry
🚫 prohibited forbidden
🚳 no bicycles
🚭 no smoking
🚯 no littering
🚱 non potable water
🚷 no pedestrians
📵 no mobile phones
🔞 no one under 18 nsfw
☢️ radioactive
☣️ biohazard
⬆️ up arrow
↗️ up right arrow
➡️ right arrow
↘️ down right arrow
⬇️ down arrow
↙️ down left arrow
⬅️ left arrow
↖️ up left arrow
↕️ up down arrow
↔️ left right arrow
↩️ right arrow curving left
↪️ left arrow curving right
⤴️ arrow curving up
⤵️ arrow curving down
🔃 clockwise arrows
🔄 counterclockwise arrows refresh
🔙 back arrow
🔚 end arrow
🔛 on arrow
🔜 soon arrow
🔝 top arrow
🛐 place of worship
⚛️ atom
🕉️ om
✡️ star of david
☸️ wheel of dharma
☯️ yin yang
✝️ latin cross
☦️ orthodox cross
☪️ star and crescent
☮️ peace symbol
🕎 menorah
🔯 six pointed star
🪯 khanda
♈ aries
♉ taurus
♊ gemini
♋ cancer
♌ leo
♍ virgo
♎ libra
♏ scorpio
♐ sagittarius
♑ capricorn
♒ aquarius
♓ pisces
⛎ ophiuchus
🔀 shuffle
🔁 repeat
🔂 repeat once
▶️ play
⏩ fast forward
⏭️ next track
⏯️ play pause
◀️ reverse
⏪ rewind
⏮️ previous track
🔼 up button
⏫ fast up
🔽 down button
⏬ fast down
⏸️ pause
⏹️ stop
⏺️ record
⏏️ eject
🎦 cinema
🔅 dim
🔆 bright
📶 antenna bars signal
🛜 wireless wifi
📳 vibration mode
📴 mobile phone off
♀️ female sign
♂️ male sign
⚧️ transgender symbol
✖️ multiply
➕ plus
➖ minus
➗ divide
🟰 heavy equals
♾️ infinity
‼️ double exclamation
⁉️ exclamation question
❓ question red
❔ question white
❕ exclamation white
❗ exclamation red
〰️ wavy dash
💱 currency exchange
💲 dollar sign
⚕️ medical symbol
♻️ recycle
⚜️ fleur de lis
🔱 trident
📛 name badge
🔰 beginner
⭕ hollow red circle
✅ check mark button yes done
☑️ check box
✔️ check mark
❌ cross mark no
❎ cross mark button
➰ curly loop
➿ double curly loop
〽️ part alternation mark
✳️ eight spoked asterisk
✴️ eight pointed star
❇️ sparkle
©️ copyright
®️ registered
™️ trade mark
#️⃣ keycap hash
*️⃣ keycap asterisk
0️⃣ keycap 0 zero
1️⃣ keycap 1 one
2️⃣ keycap 2 two
3️⃣ keycap 3 three
4️⃣ keycap 4 four
5️⃣ keycap 5 five
6️⃣ keycap 6 six
7️⃣ keycap 7 seven
8️⃣ keycap 8 eight
9️⃣ keycap 9 nine
🔟 keycap 10 ten
🔠 uppercase letters
🔡 lowercase letters
🔢 numbers
🔣 symbols
🔤 latin letters abc
🅰️ a button blood
🆎 ab button
🅱️ b button
🆑 cl button
🆒 cool button
🆓 free button
ℹ️ information
🆔 id button
Ⓜ️ circled m
🆕 new button
🆖 ng button
🅾️ o button
🆗 ok button
🅿️ p button parking
🆘 sos button
🆙 up button
🆚 vs button versus
🈁 japanese here
🉐 japanese bargain
㊗️ japanese congratulations
㊙️ japanese secret
🔴 red circle
🟠 orange circle
🟡 yellow circle
🟢 green circle
🔵 blue circle
🟣 purple circle
🟤 brown circle
⚫ black circle
⚪ white circle
🟥 red square
🟧 orange square
🟨 yellow square
🟩 green square
🟦 blue square
🟪 purple square
🟫 brown square
⬛ black large square
⬜ white large square
◼️ black medium square
◻️ white medium square
▪️ black small square
▫️ white small square
🔶 large orange diamond
🔷 large blue diamond
🔸 small orange diamond
🔹 small blue diamond
🔺 red triangle up
🔻 red triangle down
💠 diamond dot
🔘 radio button
🔳 white square button
🔲 black square button`,
    flags: `🏁 chequered flag finish
🚩 triangular flag red flag
🎌 crossed flags
🏴 black flag
🏳️ white flag
🏳️‍🌈 rainbow flag pride
🏳️‍⚧️ transgender flag
🏴‍☠️ pirate flag
🇺🇳 united nations un
🇪🇺 european union eu
🇦🇷 argentina
🇦🇺 australia
🇦🇹 austria
🇧🇪 belgium
🇧🇷 brazil
🇧🇬 bulgaria
🇨🇦 canada
🇨🇱 chile
🇨🇳 china
🇨🇴 colombia
🇭🇷 croatia
🇨🇿 czechia czech
🇩🇰 denmark
🇪🇬 egypt
🇪🇪 estonia
🇫🇮 finland
🇫🇷 france
🇩🇪 germany
🇬🇷 greece
🇭🇺 hungary
🇮🇸 iceland
🇮🇳 india
🇮🇩 indonesia
🇮🇪 ireland
🇮🇱 israel
🇮🇹 italy
🇯🇵 japan
🇰🇿 kazakhstan
🇰🇪 kenya
🇱🇻 latvia
🇱🇹 lithuania
🇲🇾 malaysia
🇲🇽 mexico
🇲🇩 moldova
🇲🇦 morocco
🇳🇱 netherlands
🇳🇿 new zealand
🇳🇬 nigeria
🇳🇴 norway
🇵🇰 pakistan
🇵🇸 palestine
🇵🇪 peru
🇵🇭 philippines
🇵🇱 poland
🇵🇹 portugal
🇶🇦 qatar
🇷🇴 romania
🇸🇦 saudi arabia
🇷🇸 serbia
🇸🇬 singapore
🇸🇰 slovakia
🇸🇮 slovenia
🇿🇦 south africa
🇰🇷 south korea
🇪🇸 spain
🇸🇪 sweden
🇨🇭 switzerland
🇹🇼 taiwan
🇹🇭 thailand
🇹🇷 turkey turkiye
🇺🇦 ukraine
🇦🇪 united arab emirates uae
🇬🇧 united kingdom uk britain
🏴󠁧󠁢󠁥󠁮󠁧󠁿 england
🏴󠁧󠁢󠁳󠁣󠁴󠁿 scotland
🏴󠁧󠁢󠁷󠁬󠁳󠁿 wales
🇺🇸 united states usa america
🇻🇳 vietnam`
};

export const UNICODE_CATEGORIES = [
    { id: 'people', label: 'Smileys & People', icon: 'emoji-smile' },
    { id: 'nature', label: 'Animals & Nature', icon: 'tree' },
    { id: 'food', label: 'Food & Drink', icon: 'cup-hot' },
    { id: 'activities', label: 'Activities', icon: 'controller' },
    { id: 'travel', label: 'Travel & Places', icon: 'airplane' },
    { id: 'objects', label: 'Objects', icon: 'lightbulb' },
    { id: 'symbols', label: 'Symbols', icon: 'heart' },
    { id: 'flags', label: 'Flags', icon: 'flag-fill' }
].map(cat => ({
    ...cat,
    items: RAW[cat.id].split('\n').map(line => {
        const i = line.indexOf(' ');
        const char = line.slice(0, i);
        const words = line.slice(i + 1).trim();
        return { char, name: words.split(' ')[0], words };
    })
}));
