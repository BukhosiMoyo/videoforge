#!/bin/bash
# Download SadTalker model checkpoints
# Run this once after installing SadTalker dependencies

SADTALKER_DIR="$HOME/SadTalker"
CHECKPOINTS_DIR="$SADTALKER_DIR/checkpoints"
GFPGAN_DIR="$SADTALKER_DIR/gfpgan/weights"

mkdir -p "$CHECKPOINTS_DIR"
mkdir -p "$GFPGAN_DIR"

echo "=== Downloading SadTalker model weights ==="

# SadTalker main checkpoints
echo "[1/6] Downloading SadTalker_V0.0.2_256.safetensors..."
curl -L -o "$CHECKPOINTS_DIR/SadTalker_V0.0.2_256.safetensors" \
  "https://github.com/OpenTalker/SadTalker/releases/download/v0.0.2-rc/SadTalker_V0.0.2_256.safetensors"

echo "[2/6] Downloading SadTalker_V0.0.2_512.safetensors..."
curl -L -o "$CHECKPOINTS_DIR/SadTalker_V0.0.2_512.safetensors" \
  "https://github.com/OpenTalker/SadTalker/releases/download/v0.0.2-rc/SadTalker_V0.0.2_512.safetensors"

echo "[3/6] Downloading mapping_00229-model.pth.tar..."
curl -L -o "$CHECKPOINTS_DIR/mapping_00229-model.pth.tar" \
  "https://github.com/OpenTalker/SadTalker/releases/download/v0.0.2-rc/mapping_00229-model.pth.tar"

echo "[4/6] Downloading mapping_00109-model.pth.tar..."
curl -L -o "$CHECKPOINTS_DIR/mapping_00109-model.pth.tar" \
  "https://github.com/OpenTalker/SadTalker/releases/download/v0.0.2-rc/mapping_00109-model.pth.tar"

echo "[5/6] Downloading auido2pose_00140-model.pth..."
curl -L -o "$CHECKPOINTS_DIR/auido2pose_00140-model.pth" \
  "https://github.com/OpenTalker/SadTalker/releases/download/v0.0.2-rc/auido2pose_00140-model.pth"

echo "[6/6] Downloading auido2exp_00300-model.pth..."
curl -L -o "$CHECKPOINTS_DIR/auido2exp_00300-model.pth" \
  "https://github.com/OpenTalker/SadTalker/releases/download/v0.0.2-rc/auido2exp_00300-model.pth"

# GFPGAN face enhancer weights
echo "[7/8] Downloading GFPGANv1.4.pth (face enhancer)..."
curl -L -o "$GFPGAN_DIR/GFPGANv1.4.pth" \
  "https://github.com/TencentARC/GFPGAN/releases/download/v1.3.4/GFPGANv1.4.pth"

echo "[8/8] Downloading detection_Resnet50_Final.pth..."
curl -L -o "$GFPGAN_DIR/detection_Resnet50_Final.pth" \
  "https://github.com/xinntao/facexlib/releases/download/v0.1.0/detection_Resnet50_Final.pth"

echo ""
echo "=== All weights downloaded! ==="
echo "Checkpoints: $CHECKPOINTS_DIR"
ls -lh "$CHECKPOINTS_DIR"
