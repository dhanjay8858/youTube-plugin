import os
import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from youtube_transcript_api import YouTubeTranscriptApi
from youtube_transcript_api._errors import TranscriptsDisabled, NoTranscriptFound
from youtube_transcript_api.formatters import TextFormatter

from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_ollama import OllamaEmbeddings
from langchain_community.vectorstores import FAISS
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_core.prompts import PromptTemplate
from langchain_core.runnables import RunnableParallel, RunnablePassthrough, RunnableLambda
from langchain_core.output_parsers import StrOutputParser

from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

gemini_api_key = os.getenv("GEMINI_API_KEY")
if not gemini_api_key:
    raise ValueError("GEMINI_API_KEY is not set. Please create a .env file containing GEMINI_API_KEY.")

# Initialize FastAPI App
app = FastAPI(title="YouTube AI Chat RAG Backend")

# Configure CORS Middleware (CRITICAL for Chrome Extensions)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Allows all origins including chrome-extension://
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Global variables to store active session state
vector_store = None
main_chain = None
embedding_model = None

# Request schemas
class LoadVideoRequest(BaseModel):
    video_id: str

class ChatRequest(BaseModel):
    question: str

# Helper to format retrieved documents
def format_docs(retrieved_docs):
    return " ".join([doc.page_content for doc in retrieved_docs])

@app.get("/status")
async def get_status():
    """Health check endpoint used by the extension popup to check connection state."""
    return {"status": "online"}

@app.post("/load-video")
async def load_video(request: LoadVideoRequest):
    """
    Fetches transcript, chunks text, creates embeddings using Ollama,
    and indexes into FAISS Vector Store.
    """
    global vector_store, main_chain, embedding_model
    video_id = request.video_id
    
    try:
        # 1. Fetch transcript (Try English first, then Hindi as fallback)
        transcript = None
        try:
            transcript = YouTubeTranscriptApi().fetch(video_id, languages=["en", "hi"])
        except (NoTranscriptFound, TranscriptsDisabled):
            # Try fetching whatever language is available
            transcript_list = YouTubeTranscriptApi.list_transcripts(video_id)
            transcript = transcript_list.find_transcript(["en", "hi"]).fetch()
            
        text = TextFormatter().format_transcript(transcript)
        
        # 2. Chunk transcript
        splitter = RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=200)
        chunks = splitter.create_documents([text])
        
        if not chunks:
            raise HTTPException(status_code=400, detail="Transcript is empty or could not be chunked.")
            
        # 3. Create Ollama Embeddings & FAISS store
        # Ensure embedding model is initialized
        if embedding_model is None:
            embedding_model = OllamaEmbeddings(model="nomic-embed-text:v1.5")
            
        vector_store = FAISS.from_documents(chunks, embedding_model)
        
        # 4. Create retriever
        retriever = vector_store.as_retriever(search_type="similarity", search_kwargs={"k": 4})
        
        # 5. Build LangChain RAG pipeline
        llm = ChatGoogleGenerativeAI(
            model="gemini-2.5-flash",
            temperature=0.2,
            google_api_key=gemini_api_key
        )
        
        prompt = PromptTemplate(
            template="""
            You are a helpful assistant.
            Answer ONLY from the provided transcript context.
            If context is not available, say 'I don't know'.
            
            {context}
            
            Question: {question}
            """,
            input_variables=["context", "question"],
        )
        
        parallel_chain = RunnableParallel({
            'context': retriever | RunnableLambda(format_docs),
            'question': RunnablePassthrough()
        })
        
        parser = StrOutputParser()
        main_chain = parallel_chain | prompt | llm | parser
        
        return {"status": "success"}
        
    except TranscriptsDisabled:
        raise HTTPException(status_code=400, detail="Transcript is disabled for this video.")
    except (NoTranscriptFound, Exception) as e:
        raise HTTPException(status_code=400, detail=f"Failed to load video: {str(e)}")

@app.post("/chat")
async def chat(request: ChatRequest):
    """
    Submits user query to the loaded RAG pipeline.
    """
    global main_chain
    if main_chain is None:
        raise HTTPException(status_code=400, detail="No video is currently loaded. Please index a video first.")
        
    try:
        answer = main_chain.invoke(request.question)
        return {"answer": answer}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error generating answer: {str(e)}")

@app.post("/clear-chat")
async def clear_chat():
    """Wipes active session state."""
    global vector_store, main_chain
    vector_store = None
    main_chain = None
    return {"status": "success"}

if __name__ == "__main__":
    # Start the server locally on port 8000
    uvicorn.run(app, host="0.0.0.0", port=8000)
