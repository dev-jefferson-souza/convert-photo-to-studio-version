import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;

async function test() {
  console.log("Loading model...");
  const segmenter = await pipeline('image-segmentation', 'briaai/RMBG-1.4');
  console.log("Model loaded. Segmenting...");
  
  const url = 'https://raw.githubusercontent.com/xenova/transformers.js/main/tests/assets/car.jpg';
  const result = await segmenter(url);
  console.log("Result type:", Array.isArray(result) ? "Array" : typeof result);
  console.log("Keys:", Object.keys(result));
  if (Array.isArray(result)) {
     console.log(result.map(r => Object.keys(r)));
  } else if (result.mask) {
     console.log("Mask exists. Shape:", result.mask.width, result.mask.height);
  }
}

test().catch(console.error);
