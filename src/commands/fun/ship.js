const { AttachmentBuilder } = require('discord.js');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const IMAGE_WIDTH = 1000;
const IMAGE_HEIGHT = 400;

module.exports = {
  name: 'ship',
  description: 'See how compatible two users are.',
  category: 'fun',
  canBeUsedExternally: true,
  options: [
    { name: 'user1', description: 'The first person', type: 6, required: true },
    { name: 'user2', description: 'The second person', type: 6, required: true },
  ],

  async execute(context) {
    const isSlash = typeof context.isChatInputCommand === 'function' && context.isChatInputCommand();
    const mentionedUsers = context.mentions?.users ? Array.from(context.mentions.users.values()) : [];
    const firstUser = isSlash ? context.options.getUser('user1') : mentionedUsers[0];
    const secondUser = isSlash ? context.options.getUser('user2') : mentionedUsers[1];

    if (!firstUser || !secondUser) {
      const content = 'Choose two users to ship. Example: `/ship user1: @kamer user2: @BJodfuo`';
      return isSlash ? context.reply({ content, ephemeral: true }) : context.reply(content);
    }

    if (isSlash) await context.deferReply();

    try {
      const [firstAvatar, secondAvatar] = await Promise.all([
        loadAvatar(firstUser),
        loadAvatar(secondUser),
      ]);
      const score = calculateShipScore(firstUser.id, secondUser.id);
      const image = renderShipImage(firstUser, secondUser, score, firstAvatar, secondAvatar);
      const payload = {
        content: `${firstUser} :two_hearts: ${secondUser} -> **${makeShipName(firstUser.username, secondUser.username)}** - ${score}%`,
        files: [new AttachmentBuilder(image, { name: 'ship.png' })],
        allowedMentions: { users: [firstUser.id, secondUser.id] },
      };

      return isSlash ? context.editReply(payload) : context.reply(payload);
    } catch (error) {
      console.error('Failed to create ship image:', error);
      const content = 'I could not make the ship image right now. Try again in a moment.';
      return isSlash ? context.editReply(content) : context.reply(content);
    }
  },
};

async function loadAvatar(user) {
  try {
    const response = await fetch(user.displayAvatarURL({ extension: 'png', size: 256 }), {
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`Avatar request returned ${response.status}`);
    return await loadImage(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.warn(`Could not load avatar for ${user.id}:`, error.message);
    return null;
  }
}

function calculateShipScore(firstId, secondId) {
  if (firstId === secondId) return 100;
  let hash = 2166136261;
  for (const character of [firstId, secondId].sort().join(':')) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 101;
}

function makeShipName(firstName, secondName) {
  const first = Array.from(firstName).slice(0, 4).join('');
  const second = Array.from(secondName).slice(-4).join('');
  return `${first}${second}`.toLowerCase().slice(0, 20);
}

function getScoreCaption(score) {
  if (score < 25) return 'the stars need a minute to align.';
  if (score <= 50) return 'could work with some effort.';
  if (score <= 75) return 'there is definitely a spark.';
  return 'a dangerously good match.';
}

function renderShipImage(firstUser, secondUser, score, firstAvatar, secondAvatar) {
  const canvas = createCanvas(IMAGE_WIDTH, IMAGE_HEIGHT);
  const context = canvas.getContext('2d');

  const background = context.createLinearGradient(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
  background.addColorStop(0, '#21101a');
  background.addColorStop(0.52, '#390d25');
  background.addColorStop(1, '#120e14');
  context.fillStyle = background;
  context.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);

  const glow = context.createRadialGradient(500, 186, 12, 500, 186, 390);
  glow.addColorStop(0, 'rgba(235, 50, 125, 0.19)');
  glow.addColorStop(1, 'rgba(235, 50, 125, 0)');
  context.fillStyle = glow;
  context.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);

  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const firstLabel = firstUser.globalName || firstUser.username;
  const secondLabel = secondUser.globalName || secondUser.username;
  drawFittedText(context, `${firstLabel}  +  ${secondLabel}`, 500, 58, 720, 29, 17, 700, '#fff7fb');

  drawAvatar(context, firstAvatar, firstUser.username, 154, 200, 102);
  drawAvatar(context, secondAvatar, secondUser.username, 846, 200, 102);
  drawHeart(context, 500, 161);

  context.fillStyle = '#fffafd';
  context.shadowColor = 'rgba(93, 8, 40, 0.28)';
  context.shadowBlur = 8;
  context.font = '800 48px Arial, sans-serif';
  context.fillText(`${score}%`, 500, 160);
  context.shadowBlur = 0;

  const barX = 274;
  const barY = 253;
  const barWidth = 452;
  const barHeight = 22;
  drawRoundedRect(context, barX, barY, barWidth, barHeight, 11, '#282327');
  const fillWidth = barWidth * score / 100;
  if (fillWidth > 0) {
    const barGradient = context.createLinearGradient(barX, 0, barX + barWidth, 0);
    barGradient.addColorStop(0, '#ff9fca');
    barGradient.addColorStop(1, '#ff4e99');
    drawRoundedRect(context, barX, barY, Math.max(barHeight, fillWidth), barHeight, 11, barGradient);
  }

  context.fillStyle = 'rgba(255, 240, 247, 0.67)';
  context.font = '600 16px Arial, sans-serif';
  context.fillText(getScoreCaption(score), 500, 307);

  const shipName = makeShipName(firstUser.username, secondUser.username);
  context.font = '600 17px Arial, sans-serif';
  const pillWidth = Math.max(124, Math.min(290, context.measureText(shipName).width + 44));
  drawRoundedRect(context, 500 - pillWidth / 2, 329, pillWidth, 33, 17, '#572139');
  context.fillStyle = '#ffbfd9';
  context.fillText(shipName, 500, 346);

  return canvas.toBuffer('image/png');
}

function drawAvatar(context, avatar, name, centerX, centerY, radius) {
  context.save();
  context.shadowColor = 'rgba(255, 85, 157, 0.3)';
  context.shadowBlur = 18;
  context.beginPath();
  context.arc(centerX, centerY, radius, 0, Math.PI * 2);
  context.fillStyle = '#7d8794';
  context.fill();
  context.restore();

  context.save();
  context.beginPath();
  context.arc(centerX, centerY, radius - 3, 0, Math.PI * 2);
  context.clip();
  if (avatar) {
    const diameter = (radius - 3) * 2;
    const scale = Math.max(diameter / avatar.width, diameter / avatar.height);
    const width = avatar.width * scale;
    const height = avatar.height * scale;
    context.drawImage(avatar, centerX - width / 2, centerY - height / 2, width, height);
  } else {
    context.fillStyle = '#7d8794';
    context.fillRect(centerX - radius, centerY - radius, radius * 2, radius * 2);
    context.fillStyle = '#ffffff';
    context.font = '700 64px Arial, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(Array.from(name)[0]?.toUpperCase() || '?', centerX, centerY);
  }
  context.restore();

  context.beginPath();
  context.arc(centerX, centerY, radius - 2, 0, Math.PI * 2);
  context.strokeStyle = '#ff78b0';
  context.lineWidth = 6;
  context.stroke();
}

function drawHeart(context, centerX, centerY) {
  context.save();
  context.translate(centerX, centerY);
  context.scale(0.83, 0.83);
  context.beginPath();
  context.moveTo(0, 76);
  context.bezierCurveTo(-28, 49, -93, 2, -93, -37);
  context.bezierCurveTo(-93, -91, -22, -93, 0, -43);
  context.bezierCurveTo(22, -93, 93, -91, 93, -37);
  context.bezierCurveTo(93, 2, 28, 49, 0, 76);
  context.closePath();

  const heartGradient = context.createLinearGradient(0, -90, 0, 76);
  heartGradient.addColorStop(0, '#ffacd0');
  heartGradient.addColorStop(1, '#ff4d91');
  context.shadowColor = 'rgba(255, 69, 142, 0.52)';
  context.shadowBlur = 30;
  context.fillStyle = heartGradient;
  context.fill();
  context.restore();
}

function drawRoundedRect(context, x, y, width, height, radius, fillStyle) {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
  context.fillStyle = fillStyle;
  context.fill();
}

function drawFittedText(context, text, x, y, maxWidth, fontSize, minFontSize, weight, color) {
  let size = fontSize;
  context.font = `${weight} ${size}px Arial, sans-serif`;
  while (context.measureText(text).width > maxWidth && size > minFontSize) {
    size -= 1;
    context.font = `${weight} ${size}px Arial, sans-serif`;
  }
  context.fillStyle = color;
  context.fillText(text, x, y, maxWidth);
}