import cors from 'cors';
import { corsOptions } from './config/cors.js';
import express from 'express';
import morgan from 'morgan';

export const app = express();

app.use(cors(corsOptions));
app.use(express.json());
app.use(morgan('dev'));

app.all("/", (req, res)=>{
    res.send("Hello from PartyPlug Server!!");
})