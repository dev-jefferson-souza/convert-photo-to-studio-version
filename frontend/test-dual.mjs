import { pipeline, env, RawImage } from '@huggingface/transformers';
env.allowLocalModels = false;

async function test() {
    console.log("Loading models...");
    const [modnet, segformer] = await Promise.all([
        pipeline('image-segmentation', 'Xenova/modnet', { device: 'cpu' }),
        pipeline('image-segmentation', 'mattmdjaga/segformer_b2_clothes', { device: 'cpu' })
    ]);
    console.log("Loaded.");
    
    const url = 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/corgi.jpg';
    const image = await RawImage.fromURL(url);
    
    console.log("Running inference...");
    const [res_mod, res_seg] = await Promise.all([
        modnet(image),
        segformer(image)
    ]);
    
    console.log("Modnet output:", Array.isArray(res_mod) ? res_mod.map(r=>r.label) : 'single');
    console.log("Segformer output:", Array.isArray(res_seg) ? res_seg.map(r=>r.label) : 'single');
}

test().catch(console.error);
