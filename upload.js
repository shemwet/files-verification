const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path')
const {exec} = require('child_process');
const connection = require('./db');
const { stderr, stdout } = require('process');
require('dotenv').config();
const currentTime = new Date();

const post = express();
post.get('/profile-upload',(req,res)=>{
    res.sendFile('upload.html',{root : path.join(__dirname,'frontEnd')});
} );
post.get('/media-upload',(req,res)=>{
    res.sendFile('post.html',{root : path.join(__dirname,'frontEnd')});
})
/*
EXTRA LOGIC THAT SENDS PROFILE PICTURE TO THE FRONT END
post.get('/profile-picture',async(req,res)=>{
    const userId = req.session.userId;
    if (!userId){
        res.redirect('/auth/sign-up');
    }
    let conn;
    try {
        conn = await connection.getConnection();
        const [result] = await conn.execute(
            'SELECT profilePictureUrl FROM users WHERE id = ?',
            [userId]
        )
        const profile = result[0].profilePictureUrl;
        res.status(200).json({profile});
    } catch (err){
        console.log(err);
        res.status(500).json({message : 'failed to load users profile picture'});
    }
})*/
const upload = multer({
    fileFilter : (req,file,cb) => {
        if (file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/')) {
            cb(null,true);
        } else {
            cb (new Error('only photos and videos are allowed',false));
        }
    },
    limits : {
        fileSize :20 * 1024 * 1024,
        files : 5
    },
    dest : path.join(__dirname,'uploads')
});

//MYLTER FOR PROFILE (OUT OF CONTEXT);
const profile = multer({
    fileFilter : function (req,file,cb){
        if (file.mimetype.startsWith('image/')){
            cb(null,true);
        } else {
            cb(new Error('only image format is allowed for this upload'),false);
        }
    },
    dest : path.join(__dirname,'uploads')
})

const meme = multer({
    fileFilter : (req,file,cb) =>{
        if (file.mimetype.startsWith('image/')|| file.mimetype.startsWith('video/')|| file.mimetype.startsWith('audio/')){
            cb(null,true);
        } else {
            cb(new Error('restricted file format,upload failed'));
        }
    },
    limits : {
        fileSize : 5 * 1024 * 1024
    },
        dest : path.join(__dirname,'memes')
})

// OUT OF CONTEXT BLOCK (RECEIVES PROFILE PICTURE FROM THE FRONT END)
post.post('/profile-data',profile.single('profilePicture'),async (req,res) => {
    const userId = req.session.userId;
    if (!userId) {
        res.status(405).json({message : 'unauthorized user please login',link:'/auth/sign-up'});
    }
const {name , bio } = req.body;        //profilePicture
let conn;
 try {
    let profilePicture = null;
    conn = await connection.getConnection();

    if (req.file) {
        const fileExt = path.extname(req.file.originalname);
        const newFileName =  `${req.file.filename}${fileExt}`;
        const newPath = path.join(__dirname,'uploads',newFileName);
        fs.renameSync(req.file.path,newPath); // moves the file to the permanent storage.
        // their was supposes to be a console report on the file upload success
        profilePicture = `/uploads/${newFileName}`; // how the file is going to be saved in the database
    }
    const data = await updatingProfile(conn,userId,name,bio,profilePicture);
     return res.status(200).json(data);
 } catch (err){
    console.error('Error during file upload',err)
    res.status(500).json({message : 'Server error during file upload'});
 } finally{
    if (conn) conn.release()
 }
})
post.post('/posts', (req,res)=>{
    const userId = req.session.userId;
    if(!userId){
        res.status(405).json({message : 'unauthorized user please login'});
        setTimeout(()=>{
            res.redirect('/auth/sign-up')
        },1500)        
    }
    upload.array('postMedia',5)(req,res,async (err)=>{
        let conn;
        try{
        if (err){
            if (err.code === 'LIMIT_FILE_SIZE'){
                return res.status(424).json({message : 'file size exceeds the threshold limit'})
            }
            if(err.code === 'LIMIT_FILE_COUNT'){
                return res.status(431).json({message : 'you uploaded more than 5 files'})
            }
            return res.status(415).json({message : err.message})
        }
    const {caption} = req.body;
        
        conn = await connection.getConnection();

        await conn.beginTransaction()
        
        const [result] = await  conn.query('INSERT INTO caption (text,userId,uploadedAt) VALUE (?,?,?)',
            [caption,userId,currentTime]
        );


        const postId = result.insertId;

        const filepaths = req.files.map(file =>{
            let finalPath;
            if (file.mimetype.startsWith('video/')){
                const thumbnail = `${file.filename}.jpg`;
                const outPut = path.join(__dirname,'uploads',thumbnail);

                finalPath = `/uploads/${thumbnail}`

                const fileExt = path.extname(file.originalname);// original filename extension
                const newFileName = `${file.filename}${fileExt}`//filename -> multer temporary filename
                const newPath = path.join(__dirname,'multimedia',newFileName);
                fs.renameSync(file.path,newPath);                
                

                const query = `ffmpeg -i ${newPath} -ss 00:00:02 -vframes 1 ${outPut}`;

                    exec(query , (err)=>{
                        if (err) {
                            return console.log('failed to perfom the query action',err);
                        }
                    })

               return {fileUrl : `/uploads/${newFileName}`,type : file.mimetype.split(`/`).shift(), thumbnail : finalPath } 

            }
            if (file.mimetype.startsWith('image/')){
                const fileExt = path.extname(file.originalname);// original filename extension
                const newFileName = `${file.filename}${fileExt}`//filename -> multer temporary filename
                const newPath = path.join(__dirname,'uploads',newFileName);
                fs.renameSync(file.path,newPath);

                 return {fileUrl : `/uploads/${newFileName}`,type : file.mimetype.split(`/`).shift()} 
            }
        })
        for (let path of filepaths){
                  if (path.type === 'image'){
                       await conn.query(
                         'INSERT INTO media (captionId,filePath,type,userId) VALUES (?,?,?,?)',
                           [postId,path.fileUrl,path.type,userId]
                       )
                  }
                  if (path.type === 'video'){
                    const [result] = await conn.query(
                         'INSERT INTO media (captionId,filePath,type,userId) VALUES (?,?,?,?)',
                           [postId,path.thumbnail,'thumbnail',userId]
                    )
                    const thumbId = result.insertId
                    await conn.query(
                        'INSERT INTO multimedia (mediaId,category,mediaPath,userId) VALUES (?,?,?,?)',
                        [thumbId,'media',path.fileUrl,userId]                    )
                  }
        }
        await conn.commit();
        res.status(201).json({message :'upload succesful'});
    } catch (err) {
        console.error('error during file upload:',err);
        res.status(415).json({message : 'server error during file upload' });
        await conn.rollback();
    } finally {
        if (conn) conn.release();
    }
  })
})

post.post('/memes',(req,res)=>{
    meme.single('meme')(req,res,async (err)=>{
        let conn,finalPath,fileUrl,mediaType,originalName;
        const userId = req.session.userId;
        if (!userId) {
            return res.status(315).json({message : 'session unavailabe please login'});
        }
        try{
            if (err) {
                if (err.code === 'LIMIT_FILE_SIZE'){
                    return res.status(416).json({message : 'file to large for a meme'});
                }
                return res.status(420).json({message : err.message});
            }
            
            const file = req.file;
            if (file.mimetype.startsWith('video/')){

                const fileEtension = path.extname(file.originalname);
                originalName = file.originalname.split('.').shift();
                const newFileName =  `${originalName}~${file.filename}${fileEtension}`;
                const newPath = path.join(__dirname,'multimedia',newFileName);
                fs.renameSync(file.path,newPath);
                
                fileUrl = `/videos/${newFileName}`;
                mediaType = file.mimetype.split(`/`).shift();

                const thumbnail = `${originalName}-${file.filename}.jpg`;
                const outPut = path.join(__dirname,'memes',thumbnail);
                
                finalPath = `/memes/${thumbnail}`
                
                const query = `ffmpeg -i ${newPath} -ss 00:00:02 -vframes 1 ${outPut}`;

                exec(query , async (err)=>{
                    if (err) {
                        return console.log('failed to perfom the query action',err);
                    }
                })
            }
            if (file.mimetype.startsWith('image/') || file.mimetype.startsWith('audio/')){

                let newPath;
    
                 const fileEtension = path.extname(file.originalname);
                 originalName = file.originalname.split('.').shift();
                 const newFileName =  `${originalName}~${file.filename}${fileEtension}`;

                 if (file.mimetype.startsWith('audio/')){
                 newPath = path.join(__dirname,'multimedia',newFileName);
                 fs.renameSync(file.path,newPath);
                 } else {
                 newPath = path.join(__dirname,'memes',newFileName);
                 fs.renameSync(file.path,newPath);
                 }
                 
                 fileUrl = `/memes/${newFileName}`;
                 mediaType = file.mimetype.split(`/`).shift();
            }
            conn = await connection.getConnection();
            await conn.beginTransaction();

            if (mediaType === 'image'){
                   await conn.query('INSERT INTO memes (userId,type,memePath,postedAt) VALUES (?,?,?,?)',
                       [userId,mediaType,fileUrl,currentTime]
                   );
            }

            if (mediaType === 'video'){
                const [result] = await conn.query(
                     'INSERT INTO memes (userId,type,memePath,postedAt) VALUES (?,?,?,?)',
                     [userId,'thumbnail',finalPath,currentTime]
                )
                    const thumbId = result.insertId;

                    await conn.query(
                        'INSERT INTO multimedia (mediaId,category,mediaPath,userId) VALUES (?,?,?,?)',
                        [thumbId,'memes',fileUrl,userId]
                    )                
            }

            if (mediaType === 'audio'){
                   const [result] = await conn.query('INSERT INTO memes (userId,type,memePath,postedAt) VALUES (?,?,?,?)',
                       [userId,mediaType,originalName,currentTime]
                   )
                   const audioId = result.insertId;

                    await conn.query(
                        'INSERT INTO multimedia (mediaId,category,mediaPath,userId) VALUES (?,?,?,?)',
                        [audioId,'audio',fileUrl,userId]
                    )                           
            }
            conn.commit();
            res.status(201).json({message : 'uploaded succesfully'});
        } catch (err){
            conn.rollback();
            console.log(err);
            res.status(316).json({message : 'failed to save data to the database'});
        } finally{
            if (conn) conn.release();
        }
    })
})

//CODE OUT OF CONTEXT (HANDLES USERS PROFILE UPDATE)
async function updatingProfile(conn,userId,name,bio,profilePicture){
    const [user] = await conn.execute(
        'SELECT id FROM users WHERE id = ?',
        [userId]
    );
    const columns = [];
    const values  = [];

    if (user.length > 0){
        if (name) {
            columns.push('userName = ?');
            values.push(name);
        }
        if (bio) {
            columns.push('bio = ?');
            values.push(bio)
        }
        if (profilePicture){
            columns.push('profilePictureUrl = ?');
            values.push(profilePicture);
        }
    }
    if (columns.length > 0){
        query = `UPDATE users SET ${columns.join(',')} WHERE id = ?`;
        values.push(userId);
        await conn.execute(query,values);

        return { message :'updated'};
    }
}
module.exports = post