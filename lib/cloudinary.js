const { v2: cloudinary } = require('cloudinary');
const { config } = require('./config');

cloudinary.config({
  cloud_name: config.cloudinaryCloudName,
  api_key: config.cloudinaryApiKey,
  api_secret: config.cloudinaryApiSecret,
  secure: true,
});

const uploadBuffer = (file) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: config.cloudinaryFolder,
        resource_type: 'auto',
        filename_override: file.originalname,
        use_filename: true,
        unique_filename: true,
      },
      (error, result) => {
        if (error) {
          reject(error);
          return;
        }

        resolve({
          originalName: file.originalname,
          cloudinaryPublicId: result.public_id,
          cloudinaryResourceType: result.resource_type,
          fileUrl: result.secure_url,
          mimeType: file.mimetype,
          size: file.size,
        });
      },
    );

    stream.end(file.buffer);
  });

const deleteAsset = async (asset) => {
  if (!asset?.cloudinary_public_id) return;

  await cloudinary.uploader.destroy(asset.cloudinary_public_id, {
    resource_type: asset.cloudinary_resource_type || 'image',
  });
};

module.exports = {
  uploadBuffer,
  deleteAsset,
};
