import { pipeline, env } from '@huggingface/transformers';
import fs from 'fs';
import { Canvas, Image, ImageData } from 'canvas';

env.allowLocalModels = false;

const labelsToKeep = [
    'Hat', 'Hair', 'Sunglasses', 'Upper-clothes', 'Skirt', 'Pants', 
    'Dress', 'Belt', 'Face', 'Left-leg', 'Right-leg', 'Left-arm', 
    'Right-arm', 'Bag', 'Scarf'
];

async function run() {
    console.log("Loading model...");
    const segmenter = await pipeline('image-segmentation', 'mattmdjaga/segformer_b2_clothes');
    
    // We will test on a dummy image URL (we'll just verify the output structure)
    console.log("Model loaded successfully.");
}

run().catch(console.error);
