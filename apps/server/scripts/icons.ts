import sharp from "sharp";

const source = "../../assets/done-app-icon.jpg";

for (const size of [180, 192, 512]) {
  await sharp(source).resize(size, size, { fit: "cover" }).png().toFile(`public/icons/icon-${size}.png`);
}
