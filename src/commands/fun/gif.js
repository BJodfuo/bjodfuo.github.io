const { lookup } = require('node:dns/promises');
const { isIP } = require('node:net');
const http = require('node:http');
const https = require('node:https');
const { AttachmentBuilder } = require('discord.js');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const GIFEncoder = require('gif-encoder-2');
const { imageSize } = require('image-size');
const fetch = require('node-fetch');

const CANVAS_SIZE = 480;
const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const MAX_INPUT_PIXELS = 12_000_000;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const FRAME_COUNT = 10;
const FRAME_DELAY_MS = 100;
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

module.exports = {
  name: 'gif',
  description: 'Turn an image into a GIF, optionally with a speech bubble.',
  category: 'fun',
  canBeUsedExternally: true,
  options: [
    { name: 'image', description: 'Upload an image to animate', type: 11, required: false },
    { name: 'url', description: 'A direct link to an image', type: 3, required: false, max_length: 2048 },
    { name: 'bubble', description: 'Text to put in a comic-style speech bubble', type: 3, required: false, max_length: 160 },
    { name: 'private', description: 'Only show the result to you', type: 5, required: false },
    { name: 'spoiler', description: 'Hide the GIF behind a spoiler cover', type: 5, required: false },
  ],

  async execute(context, args = []) {
    const isSlash = typeof context.isChatInputCommand === 'function' && context.isChatInputCommand();
    const attachment = isSlash
      ? context.options.getAttachment('image')
      : context.attachments?.first?.();
    const imageUrl = isSlash
      ? context.options.getString('url')
      : args.find(argument => /^https?:\/\//i.test(argument));
    const bubbleText = (isSlash
      ? context.options.getString('bubble')
      : getLegacyBubbleText(args, imageUrl))?.trim();
    const privateReply = isSlash && context.options.getBoolean('private') === true;
    const spoiler = isSlash && context.options.getBoolean('spoiler') === true;

    if (Boolean(attachment) === Boolean(imageUrl)) {
      const content = 'Provide exactly one source: upload an image or give me a direct image URL.';
      return isSlash ? context.reply({ content, ephemeral: true }) : context.reply(content);
    }

    if (attachment && attachment.size > MAX_INPUT_BYTES) {
      const content = 'That image is too large. The limit is 8 MB.';
      return isSlash ? context.reply({ content, ephemeral: true }) : context.reply(content);
    }

    if (isSlash) await context.deferReply({ ephemeral: privateReply });

    try {
      const validatedUrl = imageUrl ? await validatePublicImageUrl(imageUrl) : null;
      const source = attachment
        ? { url: attachment.url, contentType: attachment.contentType, trusted: true }
        : { url: imageUrl, trusted: false, validation: validatedUrl };
      const imageBuffer = await downloadImage(source);
      const dimensions = imageSize(imageBuffer);
      if (!dimensions.width || !dimensions.height || dimensions.width * dimensions.height > MAX_INPUT_PIXELS) {
        throw new Error('That image is too large to process. Maximum dimensions are 12 megapixels.');
      }

      const image = await loadImage(imageBuffer);
      const gif = createGif(image, bubbleText || '');
      if (gif.length > MAX_OUTPUT_BYTES) {
        throw new Error('The generated GIF is too large to upload. Try a smaller or simpler image.');
      }

      const filename = `${spoiler ? 'SPOILER_' : ''}image.gif`;
      const payload = {
        content: bubbleText ? 'Here is your GIF with a speech bubble.' : 'Here is your GIF.',
        files: [new AttachmentBuilder(gif, { name: filename })],
      };
      return isSlash ? context.editReply(payload) : context.reply(payload);
    } catch (error) {
      console.error('Failed to create GIF:', error.message || error);
      const content = error instanceof GifInputError
        ? error.message
        : 'I could not turn that into a GIF. Check that it is a supported image and try again.';
      return isSlash ? context.editReply(content) : context.reply(content);
    }
  },
};

class GifInputError extends Error { }

function getLegacyBubbleText(args, imageUrl) {
  const text = args.filter(argument => argument !== imageUrl).join(' ').trim();
  return text.replace(/^--bubble\s*/i, '').slice(0, 160);
}

async function validatePublicImageUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new GifInputError('That does not look like a valid image URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
    (url.port && !['80', '443'].includes(url.port))) {
    throw new GifInputError('Use a public HTTP or HTTPS image URL without a custom port or login.');
  }

  let addresses;
  if (isIP(url.hostname)) {
    addresses = [{ address: url.hostname }];
  } else {
    if (!url.hostname.includes('.') || url.hostname.endsWith('.local')) {
      throw new GifInputError('That URL does not point to a public image host.');
    }
    try {
      addresses = await lookup(url.hostname, { all: true, verbatim: true });
    } catch {
      throw new GifInputError('I could not find a public host for that image URL.');
    }
  }

  if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new GifInputError('That URL resolves to a private or reserved network address.');
  }
  return { hostname: url.hostname.toLowerCase(), addresses };
}

function isPublicAddress(address) {
  const version = isIP(address);
  if (version === 4) {
    const [first, second] = address.split('.').map(Number);
    return first !== 0 && first !== 10 && first !== 127 && first < 224 &&
      !(first === 100 && second >= 64 && second <= 127) &&
      !(first === 169 && second === 254) &&
      !(first === 172 && second >= 16 && second <= 31) &&
      !(first === 192 && [0, 168].includes(second)) &&
      !(first === 198 && [18, 19].includes(second)) &&
      !(first === 203 && second === 0);
  }
  if (version === 6) {
    const normalized = address.toLowerCase();
    return /^[23]/.test(normalized) && !normalized.startsWith('2001:db8:');
  }
  return false;
}

async function downloadImage({ url, contentType, trusted, validation: resolvedValidation }) {
  let validation;
  if (trusted) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !['cdn.discordapp.com', 'media.discordapp.net'].includes(parsed.hostname)) {
      throw new GifInputError('The uploaded image did not come from a supported Discord attachment host.');
    }
    validation = await validatePublicImageUrl(url);
  } else {
    validation = resolvedValidation || await validatePublicImageUrl(url);
  }

  const parsedUrl = new URL(url);
  const pinnedLookup = createPinnedLookup(validation);
  const agent = parsedUrl.protocol === 'https:'
    ? new https.Agent({ lookup: pinnedLookup })
    : new http.Agent({ lookup: pinnedLookup });
  let response;
  try {
    response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      agent,
    });
  } catch {
    agent.destroy();
    throw new GifInputError('I could not download that image. Check the link and try a direct image URL.');
  }
  if (!response.ok) {
    agent.destroy();
    throw new GifInputError(`The image host returned HTTP ${response.status}.`);
  }

  const responseType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  const actualType = responseType || contentType?.toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.has(actualType)) {
    agent.destroy();
    throw new GifInputError('Use a PNG, JPEG, WebP, or GIF image. Animated formats are reduced to their first frame.');
  }

  const declaredLength = Number(response.headers.get('content-length'));
  if (declaredLength > MAX_INPUT_BYTES) {
    agent.destroy();
    throw new GifInputError('That image is too large. The limit is 8 MB.');
  }
  if (!response.body) {
    agent.destroy();
    throw new GifInputError('The image host returned an empty response.');
  }

  const chunks = [];
  let totalBytes = 0;
  try {
    for await (const chunk of response.body) {
      totalBytes += chunk.length;
      if (totalBytes > MAX_INPUT_BYTES) {
        response.body.destroy();
        throw new GifInputError('That image is too large. The limit is 8 MB.');
      }
      chunks.push(chunk);
    }
  } finally {
    agent.destroy();
  }
  return Buffer.concat(chunks, totalBytes);
}

function createPinnedLookup(validation) {
  return (hostname, options, callback) => {
    if (hostname.toLowerCase() !== validation.hostname) {
      return callback(new Error('Image host changed during download.'));
    }
    if (options?.all) return callback(null, validation.addresses);
    const address = validation.addresses[0];
    return callback(null, address.address, address.family || isIP(address.address));
  };
}

function createGif(image, bubbleText) {
  const encoder = new GIFEncoder(CANVAS_SIZE, CANVAS_SIZE);
  encoder.start();
  encoder.setRepeat(0);
  encoder.setDelay(FRAME_DELAY_MS);
  encoder.setQuality(12);

  const canvas = createCanvas(CANVAS_SIZE, CANVAS_SIZE);
  const context = canvas.getContext('2d');
  for (let frame = 0; frame < FRAME_COUNT; frame += 1) {
    drawImageFrame(context, image, frame);
    if (bubbleText) drawSpeechBubble(context, bubbleText, frame);
    encoder.addFrame(context);
  }
  encoder.finish();
  return encoder.out.getData();
}

function drawImageFrame(context, image, frame) {
  const pulse = 1 + Math.sin(frame / FRAME_COUNT * Math.PI * 2) * 0.012;
  const scale = Math.max(CANVAS_SIZE / image.width, CANVAS_SIZE / image.height) * pulse;
  const width = image.width * scale;
  const height = image.height * scale;
  const drift = Math.sin(frame / FRAME_COUNT * Math.PI * 2) * 2;
  context.fillStyle = '#171318';
  context.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
  context.drawImage(image, (CANVAS_SIZE - width) / 2, (CANVAS_SIZE - height) / 2 + drift, width, height);
}

function drawSpeechBubble(context, value, frame) {
  const text = value.slice(0, 160);
  const fontSize = 27;
  const lineHeight = 32;
  const maxTextWidth = CANVAS_SIZE - 82;
  context.font = `700 ${fontSize}px Arial, sans-serif`;
  const wrappedLines = wrapText(context, text, maxTextWidth);
  const lines = wrappedLines.slice(0, 4);
  if (wrappedLines.length > lines.length) {
    const lastLine = Array.from(lines[lines.length - 1]);
    while (lastLine.length && context.measureText(`${lastLine.join('')}...`).width > maxTextWidth) {
      lastLine.pop();
    }
    lines[lines.length - 1] = `${lastLine.join('')}...`;
  }
  const bubbleWidth = Math.min(CANVAS_SIZE - 48, Math.max(160,
    Math.max(...lines.map(line => context.measureText(line).width)) + 44));
  const bubbleHeight = lines.length * lineHeight + 34;
  const left = (CANVAS_SIZE - bubbleWidth) / 2;
  const top = 24;
  const bounce = frame === 0 ? 0.94 : 1 + Math.sin(frame / (FRAME_COUNT - 1) * Math.PI * 2) * 0.012;

  context.save();
  context.translate(CANVAS_SIZE / 2, top + bubbleHeight / 2);
  context.scale(bounce, bounce);
  context.translate(-CANVAS_SIZE / 2, -(top + bubbleHeight / 2));
  context.shadowColor = 'rgba(0, 0, 0, 0.35)';
  context.shadowBlur = 9;
  context.beginPath();
  context.moveTo(CANVAS_SIZE / 2 - 18, top + bubbleHeight - 4);
  context.lineTo(CANVAS_SIZE / 2 + 28, top + bubbleHeight - 4);
  context.lineTo(CANVAS_SIZE / 2 + 7, top + bubbleHeight + 22);
  context.closePath();
  context.fillStyle = '#fffdf8';
  context.fill();
  context.strokeStyle = '#161318';
  context.lineWidth = 5;
  context.stroke();

  context.beginPath();
  context.roundRect(left, top, bubbleWidth, bubbleHeight, bubbleHeight / 2);
  context.fillStyle = '#fffdf8';
  context.fill();
  context.strokeStyle = '#161318';
  context.lineWidth = 5;
  context.stroke();
  context.shadowBlur = 0;

  context.fillStyle = '#171318';
  context.font = `700 ${fontSize}px Arial, sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const textTop = top + (bubbleHeight - lines.length * lineHeight) / 2 + lineHeight / 2;
  lines.forEach((line, index) => context.fillText(line, CANVAS_SIZE / 2, textTop + index * lineHeight));
  context.restore();
}

function wrapText(context, text, maxWidth) {
  const words = text.split(/\s+/).filter(Boolean).flatMap(word => {
    if (context.measureText(word).width <= maxWidth) return [word];
    const pieces = [];
    let piece = '';
    for (const character of Array.from(word)) {
      const candidate = piece + character;
      if (piece && context.measureText(candidate).width > maxWidth) {
        pieces.push(piece);
        piece = character;
      } else {
        piece = candidate;
      }
    }
    if (piece) pieces.push(piece);
    return pieces;
  });
  const lines = [];
  let line = '';
  for (const word of words) {
    const nextLine = line ? `${line} ${word}` : word;
    if (line && context.measureText(nextLine).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = nextLine;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [' '];
}