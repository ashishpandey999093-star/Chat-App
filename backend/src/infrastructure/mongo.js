import mongoose from 'mongoose';

export async function connectMongo(url) {
  const connection = mongoose.createConnection(url, { serverSelectionTimeoutMS: 10000 });
  try {
    return await connection.asPromise();
  } catch (error) {
    await connection.destroy().catch(() => {});
    throw error;
  }
}
