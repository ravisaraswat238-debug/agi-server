const whitelist = ['http://localhost:3000', 'https://agigemlab.netlify.app', 'https://agigemlab.com', 'https://www.agigemlab.com'];

export const corsOptions = {
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);

    if (whitelist.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
};
