const express = require('express');
const path = require('path');
const session = require('express-session');

require('dotenv').config();
const google = require('./google');
const registration = require('./registration');
const upload = require('./upload');
const profile = require('./profile');
const {userActivity} = require('./ipReader');
const app = express();
const port = process.env.PORT;

app.use(session({
    secret: process.env.SECRET_KEY,
    resave : false,
    saveUninitialized : false,
    cookie : {
        secure : false,
        httpOnly : true,
        maxAge : 1000*60*60*24*5
    }
}));
app.use(express.urlencoded({extended : true}));;
app.use(express.json({limit : '20mb'}));
app.use('/auth',google);
// app.use(userActivity);
app.use('/user',registration);
app.use('/upload',upload);
app.use('/uploads',express.static(path.join(__dirname,'uploads'))); // load the content within when the url starts with '/uploads'
app.use('/memes',express.static(path.join(__dirname,'memes')));
app.use('/profile',profile);
// these are middlewares since they are used in app.use();
// they function in the sercer.js and the all the routers all the other are libraries


app.listen(port, ()=>{
    console.log('server listening on port',port)
})